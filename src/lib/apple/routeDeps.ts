import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BearerPlayer } from "@/lib/supabase/bearer";
import { processDeletion, serviceDeps, dbCode, type AppleRevocationHook, type AppleTokenHook } from "@/lib/deletion/pipeline";
import { isAccountClosed } from "@/lib/deletion/blocked";
import { report } from "@/lib/report";
import { AppleKeys, appleConfig, exchangeAnyClient, revokeToken, verifyAppleIdToken, type AppleConfig } from "./revoke";
import { REVOCATION_MARK, appleLinkState, appleSubsFromUser, closureFromRecords, type AppleDeletionDeps, type CloseOutcome } from "./deletion";
import { intentSecret, verifyIntent } from "./intent";
import { tokenVault, type Vault } from "./tokenVault";
import { revokeForDeletion, type CaptureDeps, type RevokeDeps, type Rpc } from "./storedTokens";

/**
 * E1 route wiring (draft): the real dependencies of closeAppleAccount, and of the deletion processing's older-app
 * check. Everything is OFF unless BOTH the company's Sign in with Apple credentials (APPLE_*) and DELETION_INTENT_SECRET
 * are configured; neither is configured anywhere today.
 */
export type AppleDeletionSetup = { cfg: AppleConfig; secret: string };

export function appleDeletionSetup(env: Record<string, string | undefined> = process.env): AppleDeletionSetup | null {
  const cfg = appleConfig(env), secret = intentSecret(env);
  return cfg && secret ? { cfg, secret } : null;
}

// Apple's signing keys, shared by requests on the same server instance (cached one hour inside AppleKeys)
let keys: AppleKeys | null = null;
const appleKeys = () => (keys ??= new AppleKeys());
/** Tests only: forget the cached keys (a cached key set otherwise survives a later outage of Apple's key endpoint). */
export function resetAppleKeysForTests(): void { keys = null; }

/**
 * close_my_account's answer → definite or unknown (fourth review 25 Nov).
 *
 * DEFINITE (nothing committed) only when Postgres itself refused the statement and PostgREST passed that refusal back
 * as a client error: an SQLSTATE in a class where the statement is rolled back by the database's own decision —
 *   P0 (our raise exception: reauth_required, staff_role, …), 22 (data), 23 (integrity), 28 (authorization),
 *   40 (serialization failure / deadlock: rolled back), 42 (privilege / syntax) —
 * with an HTTP 4xx status (or no status at all, as in tests).
 * Everything else is UNKNOWN and goes to the closure-status recovery: PostgREST's own codes (PGRST…: connection,
 * pool and schema-cache errors, time-outs), gateway and transport failures (no code, 5xx, status 0), query
 * cancellation or shutdown (57…), connection exceptions (08…), resource or internal errors (53, 58, XX), any 5xx.
 */
const DEFINITE_CLASSES = new Set(["P0", "22", "23", "28", "40", "42"]);
const SQLSTATE = /^[0-9A-Z]{5}$/;

export function closeOutcomeOf(
  r: { error: { message?: string; code?: string } | null; status?: number; data?: unknown } | null | undefined,
): CloseOutcome {
  if (!r) return { ok: "unknown" };
  if (!r.error) {
    // 0151: a club's only owner is answered with the clubs waiting for MatchSlot's hand-over (named only when there are any)
    const handovers = Math.max(0, Number((r.data as { handovers?: unknown } | null)?.handovers ?? 0) || 0);
    return handovers > 0 ? { ok: true, handovers } : { ok: true };
  }
  const code = typeof r.error.code === "string" ? r.error.code : "";
  const status = typeof r.status === "number" ? r.status : null;
  const clientError = status === null || (status >= 400 && status < 500);
  if (SQLSTATE.test(code) && !code.startsWith("PGRST") && DEFINITE_CLASSES.has(code.slice(0, 2)) && clientError) {
    return { ok: false, code: dbCode(r.error) };
  }
  return { ok: "unknown" };
}

/** 19 Dec: one exchange per request; the id_token is verified against the app identifier that exchange used. */
export function exchangeThenVerify(cfg: AppleConfig, clientHint: unknown, now: () => Date) {
  let used: string | undefined;
  return {
    exchange: async (code: string, signal?: AbortSignal) => {
      const r = await exchangeAnyClient(cfg, code, clientHint, { signal });
      used = r.ok ? r.clientId : undefined;
      return r;
    },
    verify: (idToken: string) => used
      ? verifyAppleIdToken(idToken, { clientId: used, keys: appleKeys(), now: now() })
      : Promise.resolve({ ok: false as const, code: "wrong_audience" as const }),
  };
}

export function appleDeletionDeps(setup: AppleDeletionSetup, who: BearerPlayer, now: () => Date = () => new Date(), clientHint?: unknown): AppleDeletionDeps {
  const admin = createAdminClient({ timeoutMs: 10_000 });
  const ev = exchangeThenVerify(setup.cfg, clientHint, now);
  return {
    userId: who.userId,
    intentOwner: (intent) => { const v = verifyIntent(setup.secret, intent, now()); return v.ok ? v.userId : null; },
    appleSubs: async () => {
      const { data, error } = await admin.auth.admin.getUserById(who.userId);
      return error || !data?.user ? null : appleSubsFromUser(data.user);
    },
    recentlyAuthenticated: async (signal) => {
      const { data, error } = await who.player.rpc("recently_authenticated").abortSignal(signal);
      // 0175 (28 Dec): an account whose deletion is requested may still delete now, but its calls are refused except the
      // deletion ones, and this is not one of them. The same answer then comes from the token Auth accepted for this
      // request (10 minutes, as the function's). close_my_account checks it again in the database, which decides.
      if (isAccountClosed(error)) return who.signedInAt != null && who.signedInAt >= Math.floor(now().getTime() / 1000) - 600;
      return error || typeof data !== "boolean" ? null : data;
    },
    exchange: (code, signal) => ev.exchange(code, signal),
    verify: (idToken) => ev.verify(idToken),
    close: async (signal) => closeOutcomeOf(await who.player.rpc("close_my_account", { p_via: "app" }).abortSignal(signal)),
    closureStatus: async (signal) => {
      const { data, error } = await admin.from("account_deletions").select("status").eq("subject_id", who.userId).abortSignal(signal);
      return closureFromRecords(error ? null : data);
    },
    markRevocation: async (outcome) => {
      // confirmed only by Auth's own answer showing the value; anything else throws (alerted by closeAppleAccount)
      const { data, error } = await admin.auth.admin.updateUserById(who.userId, { app_metadata: { [REVOCATION_MARK]: outcome } });
      if (error || data?.user?.app_metadata?.[REVOCATION_MARK] !== outcome) throw new Error("revocation_mark_not_confirmed");
    },
    process: async () => {
      const out = await processDeletion(who.userId, await serviceDeps());
      if (out.result === "failed") await report("deletionStepFailed", "account", { code: out.code });
    },
    revoke: (token, signal) => revokeToken(setup.cfg, token, { signal }),
    alert: (event, code) => report(event, "account", { code }),
  };
}

/** The deletion processing's older-app check (pipeline hook): only when E1 is configured. */
export function appleRevocationHook(env: Record<string, string | undefined> = process.env): AppleRevocationHook | undefined {
  if (!appleDeletionSetup(env)) return undefined;
  const admin = createAdminClient({ timeoutMs: 3_000 });
  return {
    state: async (id) => {
      const { data, error } = await admin.auth.admin.getUserById(id);
      return error || !data?.user ? null : appleLinkState(data.user);
    },
    alert: (code) => report("appleRevocationSkipped", "account", { code }),
    mark: async (id) => {
      const { data, error } = await admin.auth.admin.updateUserById(id, { app_metadata: { [REVOCATION_MARK]: "skipped" } });
      if (error || data?.user?.app_metadata?.[REVOCATION_MARK] !== "skipped") throw new Error("revocation_mark_not_confirmed");
    },
  };
}

// ---------------------------------------------------------------- 0112: stored tokens (off unless configured)

/** Stored-token revocation needs the Sign in with Apple credentials AND the token key; neither is configured today. */
export type AppleTokenSetup = { cfg: AppleConfig; vault: Vault };
export function appleTokenSetup(env: Record<string, string | undefined> = process.env): AppleTokenSetup | null {
  const cfg = appleConfig(env), vault = tokenVault(env);
  return cfg && vault ? { cfg, vault } : null;
}

const adminRpc = (admin: ReturnType<typeof createAdminClient>): Rpc => (fn, args, signal) => {
  const q = admin.rpc(fn, args);
  return signal ? q.abortSignal(signal) : q;
};

export function appleTokenRevokeDeps(setup: AppleTokenSetup, admin = createAdminClient({ timeoutMs: 5_000 })): RevokeDeps {
  return {
    rpc: adminRpc(admin),
    vault: setup.vault,
    revoke: (token, signal) => revokeToken(setup.cfg, token, { signal }),
    alert: (event, code) => report(event, "account", { code }),
  };
}

/** POST /api/account/apple-token: the caller is the signed-in player (Bearer); everything else is read server-side. */
export function appleCaptureDeps(setup: AppleTokenSetup, who: BearerPlayer, now: () => Date = () => new Date(), clientHint?: unknown): CaptureDeps {
  const admin = createAdminClient({ timeoutMs: 5_000 });
  const ev = exchangeThenVerify(setup.cfg, clientHint, now);
  return {
    userId: who.userId,
    vault: setup.vault,
    rpc: adminRpc(admin),
    exchange: (code, signal) => ev.exchange(code, signal),
    verify: (idToken) => ev.verify(idToken),
    linkedSubs: async () => {
      const { data, error } = await admin.auth.admin.getUserById(who.userId);
      return error || !data?.user ? null : appleSubsFromUser(data.user);
    },
  };
}

/** The deletion processing's stored-token step (pipeline hook, before D): only when configured. */
export function appleTokenHook(env: Record<string, string | undefined> = process.env): AppleTokenHook | undefined {
  const setup = appleTokenSetup(env);
  if (!setup) return undefined;
  const admin = createAdminClient({ timeoutMs: 5_000 });
  const deps = appleTokenRevokeDeps(setup, admin);
  return {
    revoke: async (id, signal) => {
      const { data, error } = await admin.auth.admin.getUserById(id);
      const subs = error || !data?.user ? null : appleSubsFromUser(data.user);
      const out = await revokeForDeletion(id, subs, deps, signal);
      if (out !== "none" && !signal.aborted) {
        // recorded on the sign-in so the older-app check does not alert "skipped" for it; a failed record only
        // means that alert may still come (a duplicate, not a gap)
        const m = await admin.auth.admin.updateUserById(id, { app_metadata: { [REVOCATION_MARK]: out === "revoked" ? "revoked" : "pending" } });
        if (m.error) await report("appleRevocationMarkFailed", "account", { code: "stored" });
      }
      return out;
    },
  };
}

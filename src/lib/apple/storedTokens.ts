import "server-only";
import type { AppleToken, RevokeResult } from "./revoke";
import { fromPgBytea, toPgBytea, type Vault } from "./tokenVault";

/**
 * 0112: Apple refresh tokens kept (encrypted) so an account deleted from ANY platform can still revoke its Sign in
 * with Apple authorization (design approved in principle 3 Dec; docs/m5/apple-revocation.md).
 *
 * capture   — iOS, after an Apple sign-in or connection: the fresh authorization code is exchanged, the id token
 *             verified, and the refresh token stored only if the token's Apple user id is ALREADY linked to the
 *             caller's account (the account comes from the caller's session, never from the request).
 * revoke    — deletion processing, before the sign-in is removed (bounded; never blocks), and the retry schedule:
 *             decrypt → revoke → record the outcome; the database deletes the row on success and after 72 hours.
 *
 * Pure logic over injected dependencies; the wiring is in routeDeps.ts. Nothing here returns, throws or reports a
 * token or a code in clear: results and alerts carry fixed codes.
 */
// Server only: every call below runs with the service key (createAdminClient, wired in routeDeps.ts).
export type Rpc = (fn: string, args: Record<string, unknown>, signal?: AbortSignal) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
export type TokenAlert = "appleRevokeFailed" | "appleRevocationExpired" | "appleTokenUnreadable" | "appleTokenNotStored" | "appleTokenKeyUnavailable";

// ---------------------------------------------------------------- capture

export type CaptureDeps = {
  /** Exchange the authorization code (Apple /auth/token). */
  exchange: (code: string, signal?: AbortSignal) => Promise<{ ok: true; idToken: string; token: AppleToken } | { ok: false; code: string }>;
  /** Verify the id token: signature, issuer, audience = our client id, expiry. */
  verify: (idToken: string) => Promise<{ ok: true; sub: string } | { ok: false; code: string }>;
  /** The Apple user ids linked to the CALLER's account, read with the service key from Auth. null: could not read. */
  linkedSubs: () => Promise<string[] | null>;
  userId: string;
  vault: Vault;
  rpc: Rpc;
};

/**
 * A token we do not keep is simply dropped, NEVER revoked: revoking ends that Apple ID's whole authorization of
 * MatchSlot, which for a mismatched Apple ID may be another person's or another account's working sign-in.
 */
export type CaptureResult =
  | { ok: true; stored: true }
  | { ok: true; stored: false; reason: "no_refresh_token" | "being_revoked" }
  | { ok: false; status: number; code: string };

export async function captureToken(code: unknown, deps: CaptureDeps, signal?: AbortSignal): Promise<CaptureResult> {
  if (typeof code !== "string" || !code || code.length > 2048) return { ok: false, status: 400, code: "bad_request" };
  const ex = await deps.exchange(code, signal);
  if (!ex.ok) return { ok: false, status: ex.code === "apple_unavailable" ? 503 : 400, code: ex.code };
  const v = await deps.verify(ex.idToken);
  if (!v.ok) return { ok: false, status: 400, code: "identity_rejected" };
  const subs = await deps.linkedSubs();
  if (subs === null) return { ok: false, status: 503, code: "lookup_failed" };
  // identity binding: the Apple id in the VERIFIED token must already be linked to the caller's own account
  if (!subs.includes(v.sub)) return { ok: false, status: 403, code: "wrong_apple_account" };
  if (ex.token.hint !== "refresh_token") return { ok: true, stored: false, reason: "no_refresh_token" };   // an access token expires within the hour: nothing worth keeping
  const sealed = deps.vault.seal(ex.token, deps.userId, v.sub);
  const r = await deps.rpc("apple_token_store", {
    p_profile: deps.userId, p_sub: v.sub, p_ciphertext: toPgBytea(sealed.ciphertext), p_nonce: toPgBytea(sealed.nonce), p_key_id: sealed.keyId,
  }, signal);
  if (r.error) {
    const m = (r.error.message ?? "").trim();
    // a closing account: not stored; its revocation runs through deletion (the fresh-code path on iOS first)
    if (m === "account_closed") return { ok: false, status: 409, code: "account_closed" };
    // capture paused by forward recovery (supabase/recovery/0112_pause_capture.sql): the app ignores it
    if (m === "capture_paused") return { ok: false, status: 503, code: "capture_paused" };
    return { ok: false, status: 500, code: "store_failed" };
  }
  if (r.data === "being_revoked") return { ok: true, stored: false, reason: "being_revoked" };
  return { ok: true, stored: true };
}

// ---------------------------------------------------------------- revoke

export type RevokeDeps = {
  rpc: Rpc;
  vault: Vault;
  revoke: (token: AppleToken, signal?: AbortSignal) => Promise<RevokeResult>;
  alert: (event: TokenAlert, code: string) => Promise<void>;
};
type Row = { id: string; profile_id: string; apple_sub: string; ciphertext: unknown; nonce: unknown; key_id: string };
export type RevokeTally = { revoked: number; retry: number; expired: number; unreadable: number; subs: string[] };

/** Revoke the tokens the database hands out (leased). The caller bounds the time; an aborted run leaves the rest leased. */
export async function revokeClaimed(rows: Row[], deps: RevokeDeps, signal?: AbortSignal): Promise<RevokeTally> {
  const t: RevokeTally = { revoked: 0, retry: 0, expired: 0, unreadable: 0, subs: [] };
  for (const row of rows) {
    if (signal?.aborted) break;
    const ct = fromPgBytea(row.ciphertext), nonce = fromPgBytea(row.nonce);
    const opened = ct && nonce ? deps.vault.open({ ciphertext: ct, nonce, keyId: row.key_id }, row.profile_id, row.apple_sub)
      : { ok: false as const, reason: "corrupt" as const };
    let outcome: "revoked" | "invalid_token" | "retry", error: string | null = null;
    if (!opened.ok && opened.reason === "key_unavailable") {
      // its key is not configured here: recoverable (restore the key), so kept and retried within the 72 hours
      outcome = "retry"; error = "key_unavailable";
      await deps.alert("appleTokenKeyUnavailable", row.key_id.replace(/[^a-z0-9_]/g, "_").slice(0, 24)).catch(() => undefined);
    } else if (!opened.ok) {
      // the key is there and the bytes do not open: tampered, truncated or copied. Never will: given up now
      outcome = "invalid_token";
      await deps.alert("appleTokenUnreadable", "corrupt").catch(() => undefined);
    } else {
      const r = await deps.revoke(opened.token, signal);
      if (r.ok) outcome = "revoked";
      else {
        outcome = "retry"; error = r.code;
        // our credentials refused, or Apple refused the request: a person must look (retried meanwhile)
        if (r.code !== "apple_unavailable") await deps.alert("appleRevokeFailed", r.code).catch(() => undefined);
      }
    }
    if (signal?.aborted) break;      // the lease (2 minutes) expires and a later run records it
    const res = await deps.rpc("apple_token_result", { p_id: row.id, p_outcome: outcome, p_error: error }, signal);
    if (res.error) continue;          // not recorded: the lease expires, a later run tries again (revoking twice is harmless)
    if (res.data === "expired") { t.expired++; await deps.alert("appleRevocationExpired", "deadline").catch(() => undefined); }
    else if (outcome === "revoked") { t.revoked++; t.subs.push(row.apple_sub); }
    else if (outcome === "invalid_token") t.unreadable++;
    else t.retry++;
  }
  return t;
}

export type StoredOutcome = "revoked" | "pending" | "none";

/**
 * Deletion processing, before the sign-in is removed: make every stored token of the account due, try to revoke them
 * now. "revoked": every Apple identity still linked to the account was revoked in this run; "pending": some token is
 * left for the retry schedule (72 hours); "none": nothing stored (an account from before 0112, or the website only).
 */
export async function revokeForDeletion(subject: string, linkedSubs: string[] | null, deps: RevokeDeps, signal?: AbortSignal): Promise<StoredOutcome> {
  const b = await deps.rpc("apple_token_begin_revocation", { p_profile: subject }, signal);
  if (b.error || typeof b.data !== "number") return "pending";
  if (b.data === 0) return "none";
  const c = await deps.rpc("apple_token_claim", { p_profile: subject, p_limit: 10 }, signal);
  const rows = !c.error && Array.isArray(c.data) ? (c.data as Row[]) : [];
  const t = await revokeClaimed(rows, deps, signal);
  const left = await deps.rpc("apple_token_pending", { p_profile: subject }, signal);
  if (left.error || left.data !== 0) return "pending";
  const all = (linkedSubs ?? []).every((s) => t.subs.includes(s));
  return t.revoked > 0 && linkedSubs !== null && all ? "revoked" : "pending";
}

/** The retry schedule's revocation pass (only when Apple and the key are configured). Counts only. Expiry is NOT here:
 *  it runs on its own, first, whatever the configuration (expireTokens). */
export async function revokeDue(deps: RevokeDeps, limit: number, signal?: AbortSignal): Promise<RevokeTally & { ok: boolean }> {
  const c = await deps.rpc("apple_token_claim", { p_profile: null, p_limit: limit }, signal);
  if (c.error) return { revoked: 0, retry: 0, expired: 0, unreadable: 0, subs: [], ok: false };
  const t = await revokeClaimed(Array.isArray(c.data) ? (c.data as Row[]) : [], deps, signal);
  return { ...t, subs: [], ok: true };
}

// Retention (expiry) is in ./retention.ts: it needs neither Apple nor the key, so it never loads this module.

// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
import { randomBytes } from "node:crypto";
import { AppleToken, type RevokeResult } from "./revoke";
import { tokenVault, toPgBytea } from "./tokenVault";
import { captureToken, revokeClaimed, revokeDue, revokeForDeletion, type CaptureDeps, type RevokeDeps } from "./storedTokens";

const vault = tokenVault({ APPLE_TOKEN_KEY: randomBytes(32).toString("base64"), APPLE_TOKEN_KEY_ID: "k1" })!;
const ME = "9a000000-0000-4000-8000-0000000000a1";
const SUB = "001234.mine.0001", OTHER = "009999.someone-else.0001";
const REFRESH = "r.SECRET-refresh-0123456789abcdef", CODE = "c.SECRET-authorization-code-0123";

// ---------------------------------------------------------------- scrubber: nothing we hand out may carry a secret
let seen: unknown[] = [];
const spies: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  seen = [];
  for (const m of ["log", "info", "warn", "error", "debug"] as const) {
    spies.push(vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { seen.push(a); }));
  }
});
afterEach(() => {
  spies.splice(0).forEach((s) => s.mockRestore());
  const all = JSON.stringify(seen, (_k, v) => (Buffer.isBuffer(v) ? v.toString("utf8") : v));
  expect(all).not.toContain(REFRESH);
  expect(all).not.toContain(CODE);
  expect(all).not.toContain("SECRET");
});

function captureDeps(over: Partial<CaptureDeps> = {}): CaptureDeps & { rpcCalls: { fn: string; args: Record<string, unknown> }[] } {
  const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
  return {
    rpcCalls,
    userId: ME,
    vault,
    exchange: async () => ({ ok: true, idToken: "header.payload.sig", token: new AppleToken(REFRESH, "refresh_token") }),
    verify: async () => ({ ok: true, sub: SUB }),
    linkedSubs: async () => [SUB],
    rpc: async (fn, args) => { rpcCalls.push({ fn, args }); seen.push({ fn, args }); return { data: "stored", error: null }; },
    ...over,
  };
}

describe("0112 capture: bound to the caller's own Apple identity, encrypted, never echoed", () => {
  it("stores the verified, linked identity's refresh token, encrypted, for the bearer's account", async () => {
    const d = captureDeps();
    const r = await captureToken(CODE, d);
    expect(r).toEqual({ ok: true, stored: true });
    expect(d.rpcCalls).toHaveLength(1);
    const a = d.rpcCalls[0].args;
    expect(d.rpcCalls[0].fn).toBe("apple_token_store");
    expect(a.p_profile).toBe(ME);
    expect(a.p_sub).toBe(SUB);
    expect(a.p_key_id).toBe("k1");
    expect(String(a.p_ciphertext)).toMatch(/^\\x[0-9a-f]+$/);
    expect(JSON.stringify(a)).not.toContain(REFRESH);
    expect(JSON.stringify(a)).not.toContain(Buffer.from(REFRESH.slice(0, 10)).toString("hex"));
    expect(JSON.stringify(r)).not.toContain(REFRESH);
  });
  it("an Apple id not linked to this account: refused (403), nothing stored, the token is NOT revoked", async () => {
    const revoke = vi.fn();
    const d = captureDeps({ verify: async () => ({ ok: true, sub: OTHER }) });
    expect(await captureToken(CODE, { ...d, ...({ revoke } as object) })).toEqual({ ok: false, status: 403, code: "wrong_apple_account" });
    expect(d.rpcCalls).toEqual([]);
    expect(revoke).not.toHaveBeenCalled();
  });
  it("an id token that fails verification: refused, nothing stored", async () => {
    const d = captureDeps({ verify: async () => ({ ok: false, code: "wrong_audience" }) });
    expect(await captureToken(CODE, d)).toEqual({ ok: false, status: 400, code: "identity_rejected" });
    expect(d.rpcCalls).toEqual([]);
  });
  it("the linked identities cannot be read: refused (503), nothing stored", async () => {
    const d = captureDeps({ linkedSubs: async () => null });
    expect(await captureToken(CODE, d)).toEqual({ ok: false, status: 503, code: "lookup_failed" });
    expect(d.rpcCalls).toEqual([]);
  });
  it("Apple refuses or is down: refused, nothing stored", async () => {
    for (const [code, status] of [["code_rejected", 400], ["apple_unavailable", 503], ["exchange_failed", 400]] as const) {
      const d = captureDeps({ exchange: async () => ({ ok: false, code }) });
      expect(await captureToken(CODE, d)).toEqual({ ok: false, status, code });
      expect(d.rpcCalls).toEqual([]);
    }
  });
  it("a missing or oversized code: 400 before calling Apple", async () => {
    const exchange = vi.fn();
    for (const c of [undefined, "", 42, "x".repeat(2049)]) {
      expect(await captureToken(c, captureDeps({ exchange }))).toEqual({ ok: false, status: 400, code: "bad_request" });
    }
    expect(exchange).not.toHaveBeenCalled();
  });
  it("only an access token (no refresh token): nothing worth keeping, not stored", async () => {
    const d = captureDeps({ exchange: async () => ({ ok: true, idToken: "h.p.s", token: new AppleToken(REFRESH, "access_token") }) });
    expect(await captureToken(CODE, d)).toEqual({ ok: true, stored: false, reason: "no_refresh_token" });
    expect(d.rpcCalls).toEqual([]);
  });
  it("a closing account: 409, and the database's refusal is all that decides it", async () => {
    const d = captureDeps({ rpc: async () => ({ data: null, error: { message: "account_closed", code: "P0001" } }) });
    expect(await captureToken(CODE, d)).toEqual({ ok: false, status: 409, code: "account_closed" });
  });
  it("any other database error: 500 store_failed, its text never passed on", async () => {
    const d = captureDeps({ rpc: async () => ({ data: null, error: { message: `oops ${REFRESH}` } }) });
    const r = await captureToken(CODE, d);
    expect(r).toEqual({ ok: false, status: 500, code: "store_failed" });
  });
  it("a token already being revoked is left as it is", async () => {
    const d = captureDeps({ rpc: async () => ({ data: "being_revoked", error: null }) });
    expect(await captureToken(CODE, d)).toEqual({ ok: true, stored: false, reason: "being_revoked" });
  });
});

// ---------------------------------------------------------------- revocation
type Row = { id: string; profile_id: string; apple_sub: string; ciphertext: string; nonce: string; key_id: string };
function row(id: string, sub = SUB, profile = ME): Row {
  const s = vault.seal(new AppleToken(`${REFRESH}-${id}`, "refresh_token"), profile, sub);
  return { id, profile_id: profile, apple_sub: sub, ciphertext: toPgBytea(s.ciphertext), nonce: toPgBytea(s.nonce), key_id: s.keyId };
}
function revokeDeps(apple: (t: AppleToken) => RevokeResult | Promise<RevokeResult>, db: Record<string, (a: Record<string, unknown>) => unknown> = {}) {
  const results: { id: unknown; outcome: unknown; error: unknown }[] = [];
  const alerts: string[] = [];
  const revoked: string[] = [];
  const d: RevokeDeps = {
    vault,
    revoke: async (t) => { const r = await apple(t); if (r.ok) revoked.push(t.reveal()); return r; },
    alert: async (e, c) => { alerts.push(`${e}:${c}`); seen.push({ e, c }); },
    rpc: async (fn, a) => {
      seen.push({ fn, a });
      if (db[fn]) return { data: db[fn](a), error: null };
      if (fn === "apple_token_result") { results.push({ id: a.p_id, outcome: a.p_outcome, error: a.p_error }); return { data: a.p_outcome === "retry" ? "retry" : "deleted", error: null }; }
      return { data: null, error: { message: "unexpected" } };
    },
  };
  return { d, results, alerts, revoked };
}

describe("0112 revocation of stored tokens", () => {
  it("each token is decrypted and revoked; success is recorded (the database deletes it)", async () => {
    const { d, results, revoked, alerts } = revokeDeps(() => ({ ok: true }));
    const t = await revokeClaimed([row("a"), row("b", "002.second")], d);
    expect(revoked).toEqual([`${REFRESH}-a`, `${REFRESH}-b`]);
    expect(results).toEqual([{ id: "a", outcome: "revoked", error: null }, { id: "b", outcome: "revoked", error: null }]);
    expect(t).toMatchObject({ revoked: 2, retry: 0, subs: [SUB, "002.second"] });
    expect(alerts).toEqual([]);
  });
  it("Apple unavailable: retried later, no alert yet", async () => {
    const { d, results, alerts } = revokeDeps(() => ({ ok: false, code: "apple_unavailable" }));
    expect(await revokeClaimed([row("a")], d)).toMatchObject({ retry: 1, revoked: 0 });
    expect(results).toEqual([{ id: "a", outcome: "retry", error: "apple_unavailable" }]);
    expect(alerts).toEqual([]);
  });
  it("Apple refuses the request (our credentials): retried AND alerted, never deleted as if done", async () => {
    const { d, results, alerts } = revokeDeps(() => ({ ok: false, code: "revoke_failed" }));
    await revokeClaimed([row("a")], d);
    expect(results).toEqual([{ id: "a", outcome: "retry", error: "revoke_failed" }]);
    expect(alerts).toEqual(["appleRevokeFailed:revoke_failed"]);
  });
  it("a token that cannot be decrypted is given up at once and alerted (retrying cannot help)", async () => {
    const r = row("a"); r.key_id = "k-old";
    const bad = row("b"); bad.ciphertext = "\\x00";
    const { d, results, alerts, revoked } = revokeDeps(() => ({ ok: true }));
    expect(await revokeClaimed([r, bad], d)).toMatchObject({ unreadable: 2 });
    expect(results.map((x) => x.outcome)).toEqual(["invalid_token", "invalid_token"]);
    expect(alerts).toEqual(["appleTokenUnreadable:k_old", "appleTokenUnreadable:k1"]);
    expect(revoked).toEqual([]);
  });
  it("a row moved to another account (copied ciphertext) does not decrypt", async () => {
    const r = row("a"); r.profile_id = "9a000000-0000-4000-8000-0000000000ff";
    const { d, results } = revokeDeps(() => ({ ok: true }));
    await revokeClaimed([r], d);
    expect(results[0].outcome).toBe("invalid_token");
  });
  it("the last attempt past 72 hours: the database deletes it and we alert", async () => {
    const { d, alerts } = revokeDeps(() => ({ ok: false, code: "apple_unavailable" }), { apple_token_result: () => "expired" });
    expect(await revokeClaimed([row("a")], d)).toMatchObject({ expired: 1 });
    expect(alerts).toEqual(["appleRevocationExpired:deadline"]);
  });
  it("aborted (the deletion's time limit): stops; nothing more is attempted or recorded", async () => {
    const ctl = new AbortController();
    const { d, results, revoked } = revokeDeps(() => { ctl.abort(); return { ok: true }; });
    await revokeClaimed([row("a"), row("b")], d, ctl.signal);
    expect(revoked).toEqual([`${REFRESH}-a`]);
    expect(results).toEqual([]);   // the lease expires; a later run records it (revoking twice is harmless)
  });

  const flow = (claim: Row[], pending: number, begin = claim.length) => ({
    apple_token_begin_revocation: () => begin, apple_token_claim: () => claim, apple_token_pending: () => pending,
  });
  it("deletion: every linked Apple identity revoked now → revoked", async () => {
    const { d } = revokeDeps(() => ({ ok: true }), flow([row("a")], 0));
    expect(await revokeForDeletion(ME, [SUB], d)).toBe("revoked");
  });
  it("deletion: nothing stored → none (an account from before, or the website only)", async () => {
    const { d } = revokeDeps(() => ({ ok: true }), flow([], 0, 0));
    expect(await revokeForDeletion(ME, [SUB], d)).toBe("none");
  });
  it("deletion: Apple down → pending (the retry schedule continues)", async () => {
    const { d } = revokeDeps(() => ({ ok: false, code: "apple_unavailable" }), flow([row("a")], 1));
    expect(await revokeForDeletion(ME, [SUB], d)).toBe("pending");
  });
  it("deletion: a second linked Apple identity with no stored token → not confirmed (pending)", async () => {
    const { d } = revokeDeps(() => ({ ok: true }), flow([row("a")], 0));
    expect(await revokeForDeletion(ME, [SUB, "003.no-token"], d)).toBe("pending");
  });
  it("deletion: the linked identities unknown → not confirmed", async () => {
    const { d } = revokeDeps(() => ({ ok: true }), flow([row("a")], 0));
    expect(await revokeForDeletion(ME, null, d)).toBe("pending");
  });
  it("deletion: the database failing at any point → pending, never thrown", async () => {
    const { d } = revokeDeps(() => ({ ok: true }));
    expect(await revokeForDeletion(ME, [SUB], d)).toBe("pending");
  });
  it("schedule: due tokens of any account, then the 72-hour sweep (alerted when it deleted any)", async () => {
    const { d, alerts } = revokeDeps(() => ({ ok: true }), { apple_token_claim: (a) => (a.p_profile === null ? [row("a")] : []), apple_token_expire: () => 2 });
    expect(await revokeDue(d, 10)).toMatchObject({ revoked: 1, swept: 2, ok: true });
    expect(alerts).toEqual(["appleRevocationExpired:sweep"]);
  });
});

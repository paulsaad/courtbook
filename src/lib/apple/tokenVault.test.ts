// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { randomBytes } from "node:crypto";
import { AppleToken } from "./revoke";
import { fromPgBytea, toPgBytea, tokenVault, vaultProblem } from "./tokenVault";

const key = () => randomBytes(32).toString("base64");
const K1 = key(), K2 = key();
const P = "9a000000-0000-4000-8000-000000000001", SUB = "001234.abcdef.0001";
const SECRET = "r.secret-refresh-token-value-0123456789";
const env1 = { APPLE_TOKEN_KEY: K1, APPLE_TOKEN_KEY_ID: "k1" };

describe("0112 token vault (AES-256-GCM)", () => {
  it("round trip: the opened token is the stored one, and never prints itself", () => {
    const v = tokenVault(env1)!;
    const s = v.seal(new AppleToken(SECRET, "refresh_token"), P, SUB);
    expect(s.keyId).toBe("k1");
    expect(s.nonce.length).toBe(12);
    const o = v.open(s, P, SUB);
    if (!o.ok) throw new Error(o.reason);
    const t = o.token;
    expect(t.reveal()).toBe(SECRET);
    expect(JSON.stringify({ t })).not.toContain(SECRET);
    expect(String(t)).toBe("[apple token]");
  });
  it("the stored bytes do not contain the token", () => {
    const s = tokenVault(env1)!.seal(new AppleToken(SECRET, "refresh_token"), P, SUB);
    expect(s.ciphertext.toString("utf8")).not.toContain(SECRET.slice(0, 12));
    expect(toPgBytea(s.ciphertext)).not.toContain(Buffer.from(SECRET.slice(0, 12)).toString("hex"));
  });
  it("a fresh nonce every time", () => {
    const v = tokenVault(env1)!;
    const a = v.seal(new AppleToken(SECRET, "refresh_token"), P, SUB), b = v.seal(new AppleToken(SECRET, "refresh_token"), P, SUB);
    expect(a.nonce.equals(b.nonce)).toBe(false);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });
  it("bound to its row: another account or Apple id does not open it", () => {
    const v = tokenVault(env1)!;
    const s = v.seal(new AppleToken(SECRET, "refresh_token"), P, SUB);
    expect(v.open(s, "9a000000-0000-4000-8000-000000000002", SUB)).toEqual({ ok: false, reason: "corrupt" });
    expect(v.open(s, P, "other.sub")).toEqual({ ok: false, reason: "corrupt" });
  });
  it("tampered bytes, a wrong nonce, a short row or different key material under the same id: corrupt (never opens)", () => {
    const v = tokenVault(env1)!;
    const s = v.seal(new AppleToken(SECRET, "refresh_token"), P, SUB);
    const bad = Buffer.from(s.ciphertext); bad[0] ^= 1;
    const corrupt = { ok: false, reason: "corrupt" };
    expect(v.open({ ...s, ciphertext: bad }, P, SUB)).toEqual(corrupt);
    expect(v.open({ ...s, nonce: randomBytes(12) }, P, SUB)).toEqual(corrupt);
    expect(v.open({ ...s, nonce: randomBytes(8) }, P, SUB)).toEqual(corrupt);
    expect(v.open({ ...s, ciphertext: s.ciphertext.subarray(0, 10) }, P, SUB)).toEqual(corrupt);
    expect(tokenVault({ APPLE_TOKEN_KEY: K2, APPLE_TOKEN_KEY_ID: "k1" })!.open(s, P, SUB)).toEqual(corrupt);
  });
  it("a key id this server does not have: key_unavailable (recoverable by configuration), not corrupt", () => {
    const s = tokenVault(env1)!.seal(new AppleToken(SECRET, "refresh_token"), P, SUB);
    expect(tokenVault({ APPLE_TOKEN_KEY: K2, APPLE_TOKEN_KEY_ID: "k2" })!.open(s, P, SUB)).toEqual({ ok: false, reason: "key_unavailable" });
    // restoring the key (as the previous one) makes the same row readable again
    const restored = tokenVault({ APPLE_TOKEN_KEY: K2, APPLE_TOKEN_KEY_ID: "k2", APPLE_TOKEN_KEY_PREVIOUS: K1, APPLE_TOKEN_KEY_PREVIOUS_ID: "k1" })!;
    expect(restored.open(s, P, SUB)).toMatchObject({ ok: true });
  });
  it("rotation: rows sealed with the previous key still open; new rows use the current one", () => {
    const old = tokenVault(env1)!.seal(new AppleToken(SECRET, "refresh_token"), P, SUB);
    const v = tokenVault({ APPLE_TOKEN_KEY: K2, APPLE_TOKEN_KEY_ID: "k2", APPLE_TOKEN_KEY_PREVIOUS: K1, APPLE_TOKEN_KEY_PREVIOUS_ID: "k1" })!;
    const o = v.open(old, P, SUB);
    expect(o.ok && o.token.reveal()).toBe(SECRET);
    expect(v.seal(new AppleToken(SECRET, "refresh_token"), P, SUB).keyId).toBe("k2");
    // after the previous key is removed, an old row is unreadable (the re-seal job must run first: docs)
    expect(tokenVault({ APPLE_TOKEN_KEY: K2, APPLE_TOKEN_KEY_ID: "k2" })!.open(old, P, SUB)).toEqual({ ok: false, reason: "key_unavailable" });
  });
  it("configuration problems are codes; any problem means off", () => {
    expect(vaultProblem({})).toBe("not_configured");
    expect(tokenVault({})).toBeNull();
    expect(vaultProblem({ APPLE_TOKEN_KEY: K1 })).toBe("bad_key");
    expect(vaultProblem({ APPLE_TOKEN_KEY: randomBytes(16).toString("base64"), APPLE_TOKEN_KEY_ID: "k1" })).toBe("bad_key");
    expect(vaultProblem({ APPLE_TOKEN_KEY: K1, APPLE_TOKEN_KEY_ID: "Key 1" })).toBe("bad_key");
    expect(vaultProblem({ ...env1, APPLE_TOKEN_KEY_PREVIOUS: "short", APPLE_TOKEN_KEY_PREVIOUS_ID: "k0" })).toBe("bad_previous_key");
    expect(vaultProblem({ ...env1, APPLE_TOKEN_KEY_PREVIOUS: K2, APPLE_TOKEN_KEY_PREVIOUS_ID: "k1" })).toBe("same_key_id");
    expect(tokenVault({ ...env1, APPLE_TOKEN_KEY_PREVIOUS: K2, APPLE_TOKEN_KEY_PREVIOUS_ID: "k1" })).toBeNull();
    const msg = String(vaultProblem({ APPLE_TOKEN_KEY: "not-a-key", APPLE_TOKEN_KEY_ID: "k1" }));
    expect(msg).not.toContain("not-a-key");
  });
  it("bytea in PostgREST's hex form, both ways; anything else is refused", () => {
    const b = randomBytes(20);
    expect(fromPgBytea(toPgBytea(b))!.equals(b)).toBe(true);
    expect(fromPgBytea("abc")).toBeNull();
    expect(fromPgBytea("\\xzz")).toBeNull();
    expect(fromPgBytea(42)).toBeNull();
  });
});

describe("19 Dec: the token's app identifier is sealed with it", () => {
  it("a token with an identifier opens with it (and its kind); one without opens exactly as before", () => {
    const v = tokenVault(env1)!;
    const o = v.open(v.seal(new AppleToken(SECRET, "access_token", "app.matchslot.mobile"), P, SUB), P, SUB);
    expect(o.ok && [o.token.reveal(), o.token.hint, o.token.clientId]).toEqual([SECRET, "access_token", "app.matchslot.mobile"]);
    const old = v.open(v.seal(new AppleToken(SECRET, "refresh_token"), P, SUB), P, SUB);
    expect(old.ok && [old.token.reveal(), old.token.clientId]).toEqual([SECRET, undefined]);
  });
  it("the identifier is inside the encryption: not readable in the stored bytes, and tampering does not open", () => {
    const v = tokenVault(env1)!;
    const s = v.seal(new AppleToken(SECRET, "refresh_token", "app.matchslot.mobile"), P, SUB);
    expect(s.ciphertext.toString("latin1")).not.toContain("matchslot");
    s.ciphertext[3] ^= 1;
    expect(v.open(s, P, SUB)).toEqual({ ok: false, reason: "corrupt" });
  });
});

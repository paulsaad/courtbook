import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createSign, generateKeyPairSync, verify } from "node:crypto";
import {
  APPLE_ORIGIN, AppleKeys, AppleToken, appleConfig, appleConfigProblem, clientSecret, exchangeAnyClient, exchangeCode, revokeToken,
  verifyAppleIdToken, type Fetch,
} from "./revoke";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const ENV = { APPLE_TEAM_ID: "ABCDE12345", APPLE_KEY_ID: "KEY1234567", APPLE_CLIENT_ID: "app.courtbook.mobile", APPLE_SIGNIN_KEY: PEM };
const cfg = appleConfig(ENV)!;
const NOW = new Date("2026-11-25T12:00:00Z");
const NOW_S = NOW.getTime() / 1000;

// Apple's id_token signing key (RS256) and a stranger's key, for signature tests
const apple = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWK = { ...apple.publicKey.export({ format: "jwk" }), kid: "AK1", alg: "RS256", use: "sig" };
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function idToken(claims: Record<string, unknown> = {}, opts: { kid?: string; alg?: string; key?: typeof apple.privateKey } = {}) {
  const head = b64({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "AK1" });
  const body = b64({ iss: APPLE_ORIGIN, aud: "app.courtbook.mobile", sub: "001234.apple-user", iat: NOW_S - 5, exp: NOW_S + 600, ...claims });
  const s = createSign("RSA-SHA256"); s.update(`${head}.${body}`);
  return `${head}.${body}.${s.sign(opts.key ?? apple.privateKey).toString("base64url")}`;
}

/** A fake Apple: records requests (never real network); answers per path. */
function fakeApple(answers: Record<string, { status: number; body?: unknown } | "throw">) {
  const calls: { path: string; form: URLSearchParams; method: string }[] = [];
  const fetchFn: Fetch = async (url, init) => {
    const path = url.replace(APPLE_ORIGIN, "");
    calls.push({ path, form: new URLSearchParams(init.body ?? ""), method: init.method });
    const a = answers[path];
    if (!a || a === "throw") throw new Error("network down");
    return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => { if (a.body === undefined) throw new Error("empty"); return a.body; } };
  };
  return { fetchFn, calls };
}
const keysOk = { "/auth/keys": { status: 200, body: { keys: [JWK] } } };
const verifyWith = (token: string, extra: Parameters<typeof fakeApple>[0] = keysOk) =>
  verifyAppleIdToken(token, { clientId: "app.courtbook.mobile", keys: new AppleKeys(fakeApple(extra).fetchFn, () => NOW.getTime()), now: NOW });

describe("configuration", () => {
  it("absent: off, and not a problem; complete: on (escaped newlines accepted)", () => {
    expect(appleConfig({})).toBeNull();
    expect(appleConfigProblem({})).toBeNull();
    expect(appleConfigProblem(ENV)).toBeNull();
    expect(appleConfigProblem({ ...ENV, APPLE_SIGNIN_KEY: PEM.replace(/\n/g, "\\n") })).toBeNull();
  });
  it("partial or malformed: a named problem, never the secret", () => {
    expect(appleConfigProblem({ APPLE_TEAM_ID: "ABCDE12345" })).toBe("apple_config_incomplete");
    expect(appleConfigProblem({ ...ENV, APPLE_TEAM_ID: "abc" })).toBe("apple_team_id_invalid");
    expect(appleConfigProblem({ ...ENV, APPLE_KEY_ID: "short" })).toBe("apple_key_id_invalid");
    expect(appleConfigProblem({ ...ENV, APPLE_CLIENT_ID: "bad id!" })).toBe("apple_client_id_invalid");
    expect(appleConfigProblem({ ...ENV, APPLE_SIGNIN_KEY: "not a key" })).toBe("apple_key_unreadable");
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    expect(appleConfigProblem({ ...ENV, APPLE_SIGNIN_KEY: rsa })).toBe("apple_key_not_p256");
  });
});

describe("client secret", () => {
  it("is an ES256 JWT with Apple's claims, valid 5 minutes, signed by the key", () => {
    const [h, b, s] = clientSecret(cfg, NOW).split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY1234567", typ: "JWT" });
    expect(JSON.parse(Buffer.from(b, "base64url").toString())).toEqual({ iss: "ABCDE12345", iat: NOW_S, exp: NOW_S + 300, aud: APPLE_ORIGIN, sub: "app.courtbook.mobile" });
    expect(Buffer.from(s, "base64url")).toHaveLength(64);   // raw r||s, as JWS requires (not DER)
    expect(verify("sha256", Buffer.from(`${h}.${b}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
  });
});

describe("step 1: exchangeCode", () => {
  it("sends the code with our client id and secret; returns the id_token and the refresh token, wrapped", async () => {
    const a = fakeApple({ "/auth/token": { status: 200, body: { id_token: "IDT", refresh_token: "RT-secret", access_token: "AT-secret" } } });
    const r = await exchangeCode(cfg, "CODE-1", { fetchFn: a.fetchFn, now: NOW });
    expect(r.ok && r.idToken).toBe("IDT");
    expect(r.ok && r.token.hint).toBe("refresh_token");
    expect(JSON.stringify(r)).not.toMatch(/RT-secret|AT-secret/);   // the token never serialises
    expect(Object.fromEntries(a.calls[0].form)).toMatchObject({ grant_type: "authorization_code", code: "CODE-1", client_id: "app.courtbook.mobile" });
  });
  it("without a refresh token, the access token is kept; without either, it fails", async () => {
    const r = await exchangeCode(cfg, "C", { fetchFn: fakeApple({ "/auth/token": { status: 200, body: { id_token: "I", access_token: "A" } } }).fetchFn });
    expect(r.ok && r.token.hint).toBe("access_token");
    expect(await exchangeCode(cfg, "C", { fetchFn: fakeApple({ "/auth/token": { status: 200, body: { id_token: "I" } } }).fetchFn })).toEqual({ ok: false, code: "exchange_failed" });
  });
  it("refusals and outages map to short codes; nothing sent without configuration or code", async () => {
    const run = (a: Parameters<typeof fakeApple>[0]) => exchangeCode(cfg, "C", { fetchFn: fakeApple(a).fetchFn });
    expect(await run({ "/auth/token": { status: 400, body: { error: "invalid_grant" } } })).toEqual({ ok: false, code: "code_rejected" });
    expect(await run({ "/auth/token": { status: 400, body: { error: "invalid_client" } } })).toEqual({ ok: false, code: "exchange_failed" });
    expect(await run({ "/auth/token": { status: 503 } })).toEqual({ ok: false, code: "apple_unavailable" });
    expect(await run({ "/auth/token": "throw" })).toEqual({ ok: false, code: "apple_unavailable" });
    const a = fakeApple({});
    expect(await exchangeCode(null, "C", { fetchFn: a.fetchFn })).toEqual({ ok: false, code: "not_configured" });
    expect(await exchangeCode(cfg, "", { fetchFn: a.fetchFn })).toEqual({ ok: false, code: "code_rejected" });
    expect(a.calls).toHaveLength(0);
  });
});

describe("step 2: verifyAppleIdToken (signature, issuer, audience, expiry)", () => {
  it("a token signed by Apple's published key, for our app, unexpired: its sub", async () => {
    expect(await verifyWith(idToken())).toEqual({ ok: true, sub: "001234.apple-user" });
    expect(await verifyWith(idToken({ aud: ["other", "app.courtbook.mobile"] }))).toEqual({ ok: true, sub: "001234.apple-user" });
  });
  it("refuses a token signed by another key, a tampered payload, or a non-RS256 algorithm", async () => {
    expect(await verifyWith(idToken({}, { key: stranger.privateKey }))).toEqual({ ok: false, code: "bad_signature" });
    const [h, , s] = idToken().split(".");
    expect(await verifyWith(`${h}.${b64({ iss: APPLE_ORIGIN, aud: "app.courtbook.mobile", sub: "attacker", iat: NOW_S, exp: NOW_S + 600 })}.${s}`)).toEqual({ ok: false, code: "bad_signature" });
    for (const alg of ["none", "HS256", "ES256"]) expect(await verifyWith(idToken({}, { alg }))).toEqual({ ok: false, code: "bad_algorithm" });
  });
  it("refuses the wrong issuer, another app's audience, an expired token and one issued in the future", async () => {
    expect(await verifyWith(idToken({ iss: "https://evil.example" }))).toEqual({ ok: false, code: "wrong_issuer" });
    expect(await verifyWith(idToken({ aud: "com.other.app" }))).toEqual({ ok: false, code: "wrong_audience" });
    expect(await verifyWith(idToken({ exp: NOW_S - 61 }))).toEqual({ ok: false, code: "expired" });
    expect(await verifyWith(idToken({ exp: undefined }))).toEqual({ ok: false, code: "expired" });
    expect(await verifyWith(idToken({ iat: NOW_S + 3600 }))).toEqual({ ok: false, code: "issued_in_future" });
    expect(await verifyWith(idToken({ sub: "" }))).toEqual({ ok: false, code: "no_subject" });
  });
  it("an unknown key id is refetched once, then refused; Apple's keys unreachable is an outage, not a verdict", async () => {
    const a = fakeApple(keysOk);
    const keys = new AppleKeys(a.fetchFn, () => NOW.getTime());
    expect(await verifyAppleIdToken(idToken(), { clientId: "app.courtbook.mobile", keys, now: NOW })).toMatchObject({ ok: true });
    expect(await verifyAppleIdToken(idToken({}, { kid: "AK9" }), { clientId: "app.courtbook.mobile", keys, now: NOW })).toEqual({ ok: false, code: "unknown_key" });
    expect(a.calls.filter((c) => c.path === "/auth/keys")).toHaveLength(2);   // cached for AK1; one refetch for AK9
    expect(await verifyWith(idToken(), { "/auth/keys": "throw" })).toEqual({ ok: false, code: "apple_unavailable" });
    expect(await verifyWith(idToken(), { "/auth/keys": { status: 500 } })).toEqual({ ok: false, code: "apple_unavailable" });
  });
  it("malformed tokens are refused before any key lookup", async () => {
    for (const t of ["", "a.b", "a.b.c.d", "!!.!!.!!"]) expect((await verifyWith(t)).ok).toBe(false);
  });
});

describe("the caller's abort signal stops Apple requests", () => {
  it("an already-aborted or later-aborted signal aborts the request (reported as unavailable)", async () => {
    const seen: AbortSignal[] = [];
    const fetchFn: Fetch = async (_u, init) => {
      seen.push(init.signal!);
      if (init.signal!.aborted) throw new Error("aborted");   // as real fetch does
      return new Promise((_r, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted"))));
    };
    const ctl = new AbortController();
    const p = exchangeCode(cfg, "C", { fetchFn, signal: ctl.signal });
    ctl.abort();
    expect(await p).toEqual({ ok: false, code: "apple_unavailable" });
    expect(seen[0].aborted).toBe(true);
    const done = new AbortController(); done.abort();
    expect(await revokeToken(cfg, new AppleToken("X", "refresh_token"), { fetchFn, signal: done.signal })).toEqual({ ok: false, code: "apple_unavailable" });
  });
});

describe("step 3: revokeToken", () => {
  it("revokes with the hint; refusals and outages are distinguished", async () => {
    const a = fakeApple({ "/auth/revoke": { status: 200 } });
    expect(await revokeToken(cfg, new AppleToken("RT-secret", "refresh_token"), { fetchFn: a.fetchFn })).toEqual({ ok: true });
    expect(Object.fromEntries(a.calls[0].form)).toMatchObject({ client_id: "app.courtbook.mobile", token: "RT-secret", token_type_hint: "refresh_token" });
    const t = new AppleToken("X", "refresh_token");
    expect(await revokeToken(cfg, t, { fetchFn: fakeApple({ "/auth/revoke": { status: 400 } }).fetchFn })).toEqual({ ok: false, code: "revoke_failed" });
    expect(await revokeToken(cfg, t, { fetchFn: fakeApple({ "/auth/revoke": { status: 503 } }).fetchFn })).toEqual({ ok: false, code: "apple_unavailable" });
    expect(await revokeToken(cfg, t, { fetchFn: fakeApple({ "/auth/revoke": "throw" }).fetchFn })).toEqual({ ok: false, code: "apple_unavailable" });
    expect(await revokeToken(null, t)).toEqual({ ok: false, code: "not_configured" });
  });
  it("AppleToken never prints its value", () => {
    const t = new AppleToken("RT-secret", "refresh_token");
    expect(`${t}`).toBe("[apple token]");
    expect(JSON.stringify({ t })).toBe('{"t":"[apple token]"}');
  });
});

describe("two app identifiers on one server (19 Dec: staging serves the staging and the live bundle)", () => {
  const STG = "app.matchslot.mobile.staging", LIVE = "app.matchslot.mobile";
  const two = appleConfig({ ...ENV, APPLE_CLIENT_ID: `${STG}, ${LIVE}` })!;
  const sub = (secret: string) => JSON.parse(Buffer.from(secret.split(".")[1], "base64url").toString()).sub;
  it("a list of up to four, the first the default; duplicates, a bad one or five: refused", () => {
    expect(two.clientIds).toEqual([STG, LIVE]);
    expect(two.clientId).toBe(STG);
    expect(appleConfigProblem({ ...ENV, APPLE_CLIENT_ID: `${STG},${STG}` })).toBe("apple_client_id_invalid");
    expect(appleConfigProblem({ ...ENV, APPLE_CLIENT_ID: `${STG},bad id!` })).toBe("apple_client_id_invalid");
    expect(appleConfigProblem({ ...ENV, APPLE_CLIENT_ID: `${STG},` })).toBe("apple_client_id_invalid");
    expect(appleConfigProblem({ ...ENV, APPLE_CLIENT_ID: "a.b.c,a.b.d,a.b.e,a.b.f,a.b.g" })).toBe("apple_client_id_invalid");
    expect(appleConfig(ENV)!.clientIds).toEqual(["app.courtbook.mobile"]);   // one identifier: as before
  });
  it("with the app's hint: only that identifier, secret signed for it; the token remembers it", async () => {
    const a = fakeApple({ "/auth/token": { status: 200, body: { id_token: "I", refresh_token: "RT" } } });
    const r = await exchangeAnyClient(two, "C", LIVE, { fetchFn: a.fetchFn, now: NOW });
    expect(r).toMatchObject({ ok: true, clientId: LIVE });
    expect(a.calls.map((c) => c.form.get("client_id"))).toEqual([LIVE]);
    expect(sub(a.calls[0].form.get("client_secret")!)).toBe(LIVE);
    expect(r.ok && r.token.clientId).toBe(LIVE);
  });
  it("a hint that is not ours: refused, Apple never called", async () => {
    const a = fakeApple({ "/auth/token": { status: 200, body: { id_token: "I", refresh_token: "RT" } } });
    expect(await exchangeAnyClient(two, "C", "com.evil.app", { fetchFn: a.fetchFn })).toEqual({ ok: false, code: "code_rejected" });
    expect(await exchangeAnyClient(two, "C", 42, { fetchFn: a.fetchFn })).toEqual({ ok: false, code: "code_rejected" });
    expect(a.calls).toEqual([]);
  });
  it("no hint (an older app): each identifier in order until Apple accepts the code", async () => {
    const calls: string[] = [];
    const fetchFn: Fetch = async (_u, init) => {
      const c = new URLSearchParams(init.body ?? "").get("client_id")!; calls.push(c);
      return c === LIVE ? { ok: true, status: 200, json: async () => ({ id_token: "I", refresh_token: "RT" }) }
        : { ok: false, status: 400, json: async () => ({ error: "invalid_client" }) };
    };
    const r = await exchangeAnyClient(two, "C", undefined, { fetchFn, now: NOW });
    expect(r).toMatchObject({ ok: true, clientId: LIVE });
    expect(calls).toEqual([STG, LIVE]);
  });
  it("no hint: Apple unavailable stops at once (no second call); every identifier refused → code_rejected", async () => {
    const down = fakeApple({ "/auth/token": { status: 503 } });
    expect(await exchangeAnyClient(two, "C", undefined, { fetchFn: down.fetchFn })).toEqual({ ok: false, code: "apple_unavailable" });
    expect(down.calls).toHaveLength(1);
    const no = fakeApple({ "/auth/token": { status: 400, body: { error: "invalid_grant" } } });
    expect(await exchangeAnyClient(two, "C", undefined, { fetchFn: no.fetchFn })).toEqual({ ok: false, code: "code_rejected" });
    expect(no.calls).toHaveLength(2);
  });
  it("revocation uses the token's identifier; one no longer configured is refused without calling Apple", async () => {
    const a = fakeApple({ "/auth/revoke": { status: 200 } });
    expect(await revokeToken(two, new AppleToken("RT", "refresh_token", LIVE), { fetchFn: a.fetchFn, now: NOW })).toEqual({ ok: true });
    expect(a.calls[0].form.get("client_id")).toBe(LIVE);
    expect(sub(a.calls[0].form.get("client_secret")!)).toBe(LIVE);
    expect(await revokeToken(two, new AppleToken("RT", "refresh_token"), { fetchFn: a.fetchFn, now: NOW })).toEqual({ ok: true });
    expect(a.calls[1].form.get("client_id")).toBe(STG);   // no identifier: the default, as before
    expect(await revokeToken(two, new AppleToken("RT", "refresh_token", "com.gone.app"), { fetchFn: a.fetchFn })).toEqual({ ok: false, code: "revoke_failed" });
    expect(a.calls).toHaveLength(2);
  });
  it("the id_token is accepted only for the identifier it was issued to", async () => {
    const keys = new AppleKeys(fakeApple(keysOk).fetchFn, () => NOW.getTime());
    const tok = idToken({ aud: LIVE });
    expect(await verifyAppleIdToken(tok, { clientId: LIVE, keys, now: NOW })).toMatchObject({ ok: true });
    expect(await verifyAppleIdToken(tok, { clientId: STG, keys, now: NOW })).toEqual({ ok: false, code: "wrong_audience" });
  });
});

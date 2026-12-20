/**
 * #202 (review 3 Dec, round 6): Apple's one-time authorization code is handed to the server only for the account that
 * just signed in or connected Apple, with that account's own token; a failure never blocks authentication; the code is
 * never logged.
 */
jest.mock("../lib/supabase", () => ({ supabase: { auth: { getSession: jest.fn() } }, supabaseOrigin: "https://x.supabase.co" }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
jest.mock("../lib/appleDeletionNative", () => ({ DELETION_SERVER: { production: "https://live.example", staging: "https://staging.example" } }));
import { CAPTURE_TIMEOUT_MS, captureAfterApple, captureAppleToken, type CaptureDeps } from "../lib/appleTokenCapture";
import { connectApple, type LinkDeps } from "../lib/appleLink";

const deps = (over: Partial<CaptureDeps> = {}): CaptureDeps & { post: jest.Mock } => ({
  on: true, server: "https://staging.example",
  session: async () => ({ userId: "u1", token: "jwt-u1" }),
  post: jest.fn(async () => ({ status: 200 })),
  ...over,
} as CaptureDeps & { post: jest.Mock });

describe("captureAppleToken", () => {
  it("sends the code once, for that account, with that account's token, to the app's own server", async () => {
    const d = deps();
    await expect(captureAppleToken(d, "u1", "code-1")).resolves.toBe("sent");
    expect(d.post).toHaveBeenCalledTimes(1);
    expect(d.post).toHaveBeenCalledWith("https://staging.example/api/account/apple-token", "jwt-u1", { authorizationCode: "code-1" }, expect.any(Object));
  });
  it("another account (or none) signed in by then: nothing is sent", async () => {
    for (const s of [{ userId: "u2", token: "jwt-u2" }, null]) {
      const d = deps({ session: async () => s });
      await expect(captureAppleToken(d, "u1", "code-1")).resolves.toBe("skipped");
      expect(d.post).not.toHaveBeenCalled();
    }
  });
  it("off, no server, or no code: nothing is sent", async () => {
    for (const [over, code] of [[{ on: false }, "c"], [{ server: null }, "c"], [{}, null], [{}, ""]] as [Partial<CaptureDeps>, string | null][]) {
      const d = deps(over);
      await expect(captureAppleToken(d, "u1", code)).resolves.toBe("skipped");
      expect(d.post).not.toHaveBeenCalled();
    }
  });
  it("never throws: a failing session read or request is swallowed", async () => {
    await expect(captureAppleToken(deps({ session: async () => { throw new Error("x"); } }), "u1", "c")).resolves.toBe("skipped");
    await expect(captureAppleToken(deps({ post: jest.fn(async () => { throw new Error("network"); }) }), "u1", "c")).resolves.toBe("sent");
    expect(() => captureAfterApple("u1", "c", () => { throw new Error("deps"); })).not.toThrow();
  });
  it("bounded: a request that never answers is abandoned at the timeout (signal aborted), once, never retried", async () => {
    let signal: AbortSignal | undefined;
    const d = deps({ timeoutMs: 30, post: jest.fn((_u: string, _t: string, _b: unknown, s: AbortSignal) => { signal = s; return new Promise(() => {}); }) });
    const t0 = Date.now();
    await expect(captureAppleToken(d, "u1", "code-1")).resolves.toBe("sent");
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(signal?.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 60));
    expect(d.post).toHaveBeenCalledTimes(1);
  });
  it("the timeout is bounded by the route's own limit", () => {
    expect(CAPTURE_TIMEOUT_MS).toBeGreaterThan(0);
    expect(CAPTURE_TIMEOUT_MS).toBeLessThanOrEqual(20_000);
  });
  it("the code never reaches the console", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    await captureAppleToken(deps({ post: jest.fn(async () => { throw new Error("network"); }) }), "u1", "SECRET-CODE");
    await captureAppleToken(deps({ session: async () => { throw new Error("SECRET-CODE"); } }), "u1", "SECRET-CODE");
    for (const s of spies) { expect(JSON.stringify(s.mock.calls)).not.toContain("SECRET-CODE"); s.mockRestore(); }
  });
});

describe("Connect Apple hands the code over only after a confirmed connection, for that account", () => {
  const user = (apple: boolean) => ({ id: "u1", identities: apple ? [{ provider: "apple" }] : [{ provider: "email" }] });
  const link = (over: Partial<LinkDeps> & { users?: ReturnType<typeof user>[] } = {}): LinkDeps & { afterLink: jest.Mock } => {
    const users = over.users ?? [user(false), user(false), user(true)];
    let i = 0;
    return {
      currentUser: async () => users[Math.min(i++, users.length - 1)],
      session: async () => ({ userId: "u1", token: "jwt-u1" }),
      credential: async () => ({ kind: "ok", token: "id-token", rawNonce: "n", name: null, code: "code-L" }),
      link: async () => ({ error: null }),
      afterLink: jest.fn(),
      ...over,
    } as LinkDeps & { afterLink: jest.Mock };
  };
  it("connected: called once with the account and the code", async () => {
    const d = link();
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: true });
    expect(d.afterLink).toHaveBeenCalledWith("u1", "code-L");
  });
  it("uncertain answer, then the server shows Apple connected: called", async () => {
    const d = link({ link: async () => ({ error: { code: "no_answer" } }) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: true });
    expect(d.afterLink).toHaveBeenCalledTimes(1);
  });
  it("refused, taken, off, failed, unconfirmed or another account: never called", async () => {
    for (const d of [
      link({ link: async () => ({ error: { code: "identity_already_exists" } }) }),
      link({ link: async () => ({ error: { code: "manual_linking_disabled" } }) }),
      link({ link: async () => ({ error: { code: "x" } }), users: [user(false), user(false), user(false)] }),
      link({ link: async () => ({ error: { code: "x" } }), users: [user(false), user(false), null as never] }),
      link({ session: async () => ({ userId: "u2", token: "jwt-u2" }) }),
    ]) {
      await connectApple(d, "u1");
      expect(d.afterLink).not.toHaveBeenCalled();
    }
  });
  it("a capture that throws never turns a connection into a failure", async () => {
    const d = link({ afterLink: jest.fn(() => { throw new Error("boom"); }) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: true });
  });
});

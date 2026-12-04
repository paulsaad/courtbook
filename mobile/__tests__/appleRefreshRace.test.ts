/**
 * Review of #192 (round 3): after a successful bound link, liveLinkDeps refreshes the same account's session so its
 * identities include Apple. Can a delayed refresh replace a NEWER account's session?
 *
 * Exercised against the real @supabase/auth-js client (the version the app ships), with memory storage and a fetch the
 * test controls: account A's refresh is held at the network while B signs in; then A's refresh answers.
 * auth-js 2.119 `_callRefreshToken` snapshots storage before the fetch and discards the rotated tokens when the stored
 * refresh token changed meanwhile ("commit guard"). Our own guard (refresh only if the stored session is still the
 * linking account) is the first line; this test pins the library behaviour we rely on behind it, so an auth-js upgrade
 * that drops the guard fails here.
 */
import { GoTrueClient } from "@supabase/auth-js";
import { liveLinkDeps } from "../lib/appleLink";

jest.mock("../lib/appleAuth", () => ({ appleCredential: jest.fn() }));

const URL = "https://db.example/auth/v1";
const user = (id: string) => ({ id, aud: "authenticated", role: "authenticated", email: `${id}@example.com`, created_at: "2026-11-01T00:00:00Z", app_metadata: {}, user_metadata: {}, identities: [] });
const session = (id: string, n: number) => ({
  access_token: `access-${id}-${n}`, refresh_token: `refresh-${id}-${n}`, token_type: "bearer", expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, user: user(id),
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function client() {
  const mem = new Map<string, string>();
  const storage = { getItem: async (k: string) => mem.get(k) ?? null, setItem: async (k: string, v: string) => { mem.set(k, v); }, removeItem: async (k: string) => { mem.delete(k); } };
  let releaseRefresh: () => void = () => {};
  const calls: string[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    calls.push(u.replace(URL, ""));
    if (u.includes("grant_type=refresh_token")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      await new Promise<void>((r) => { releaseRefresh = r; });
      const id = String(body.refresh_token).split("-")[1];
      return json(session(id, 2));                                  // A's rotated tokens, late
    }
    if (u.includes("/verify")) return json(session("B", 1));       // B signs in with an email code
    if (u.includes("/user")) return json(user("A"));
    return json({}, 404);
  };
  const auth = new GoTrueClient({ url: URL, storage, storageKey: "sb-test", autoRefreshToken: false, persistSession: true, detectSessionInUrl: false, fetch: fetchImpl as typeof fetch });
  return { auth, mem, calls, release: () => releaseRefresh() };
}

const stored = (mem: Map<string, string>) => JSON.parse(mem.get("sb-test") ?? "null");

describe("a delayed refresh after the Apple link never replaces a newer account's session", () => {
  it("A's refresh answers after B signed in: B's session stays (auth-js commit guard)", async () => {
    const c = client();
    c.mem.set("sb-test", JSON.stringify(session("A", 1)));
    const refreshing = c.auth.refreshSession();                    // A's refresh, held at the network
    await new Promise((r) => setTimeout(r, 10));
    expect(c.calls.some((x) => x.includes("grant_type=refresh_token"))).toBe(true);
    await c.auth.verifyOtp({ email: "B@example.com", token: "123456", type: "email" });
    expect(stored(c.mem).user.id).toBe("B");
    c.release();
    await refreshing;
    expect(stored(c.mem).user.id).toBe("B");                         // not replaced by A's late tokens
    expect(stored(c.mem).refresh_token).toBe("refresh-B-1");
  });

  it("our link refreshes nothing when another account is stored by the time the link answers", async () => {
    const c = client();
    c.mem.set("sb-test", JSON.stringify(session("B", 1)));
    const refresh = jest.spyOn(c.auth, "refreshSession");
    const d = liveLinkDeps(c.auth as never, { origin: "https://db.example", anonKey: "anon", fetch: (async () => json({}, 200)) as typeof fetch });
    await expect(d.link({ provider: "apple", token: "t", nonce: "n" }, { token: "access-A-1", forUser: "A" })).resolves.toEqual({ error: null });
    expect(refresh).not.toHaveBeenCalled();
    expect(stored(c.mem).user.id).toBe("B");
  });

  it("the same account still signed in: its own session is refreshed (identities current for deletion)", async () => {
    const c = client();
    c.mem.set("sb-test", JSON.stringify(session("A", 1)));
    const d = liveLinkDeps(c.auth as never, { origin: "https://db.example", anonKey: "anon", fetch: (async () => json({}, 200)) as typeof fetch });
    const linking = d.link({ provider: "apple", token: "t", nonce: "n" }, { token: "access-A-1", forUser: "A" });
    await new Promise((r) => setTimeout(r, 10));
    c.release();
    await expect(linking).resolves.toEqual({ error: null });
    expect(stored(c.mem).refresh_token).toBe("refresh-A-2");
  });
});

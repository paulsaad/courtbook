/**
 * Sign in with Apple (#187): A1 connect from Profile, A2 new-account notice, A3 credential state, A4 the sign-in library,
 * and the linking safety cases L1–L4, L7, L8 from the MatchSlot plan §7. L5, L6 (Supabase's same-email linking and
 * unconfirmed sign-ups) are server behaviour, in Main's staging script; R1–R8 deletion and revocation are the server's
 * E1 suites plus the device checks. Nothing here can show Apple's sheet: that is the staging iOS build.
 */
const mockSignInAsync = jest.fn();
jest.mock("expo-apple-authentication", () => ({
  signInAsync: (...a: unknown[]) => mockSignInAsync(...a),
  isAvailableAsync: jest.fn(async () => true),
  getCredentialStateAsync: jest.fn(),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
  AppleAuthenticationCredentialState: { REVOKED: 0, AUTHORIZED: 1, NOT_FOUND: 2, TRANSFERRED: 3 },
}));
jest.mock("expo-crypto", () => ({
  randomUUID: () => "raw",
  digestStringAsync: jest.fn(async (_alg: unknown, v: string) => `sha256(${v})`),
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
}));
const mockUpdate = { update: jest.fn(), eq: jest.fn(), is: jest.fn() };
jest.mock("../lib/supabase", () => ({
  supabase: {
    auth: { signInWithIdToken: jest.fn() },
    from: jest.fn(() => {
      const chain = {
        update: (v: unknown) => { mockUpdate.update(v); return chain; },
        eq: (...a: unknown[]) => { mockUpdate.eq(...a); return chain; },
        is: async (...a: unknown[]) => { mockUpdate.is(...a); return { error: null }; },
      };
      return chain;
    }),
  },
}));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { supabase } from "../lib/supabase";
import { isNewAppleAccount, saveAppleName, signInWithApple } from "../lib/appleAuth";
import { connectApple, LINK_TEXT, type LinkDeps, type LinkUser } from "../lib/appleLink";
import type { AppleCredential as AppleCredentialT } from "../lib/appleAuth";
import { appleUserId, checkAppleCredential, type CheckDeps } from "../lib/appleCredentialState";
import { ConnectApple } from "../components/ConnectApple";

/** Source without comments: the guards look at code, not at the notes that explain it. */
const code = (f: string) => readFileSync(join(__dirname, "..", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const idToken = jest.mocked(supabase.auth.signInWithIdToken);
const now = new Date().toISOString();
const old = "2026-01-01T00:00:00Z";
const user = (o: Record<string, unknown> = {}) => ({ id: "u1", created_at: old, identities: [{ provider: "apple" }], ...o });
beforeEach(() => { jest.clearAllMocks(); });

describe("A4: signing in with Apple", () => {
  it("the hashed nonce goes to Apple, the raw one to Supabase; name and email are asked for", async () => {
    mockSignInAsync.mockResolvedValue({ identityToken: "tok", fullName: null });
    idToken.mockResolvedValue({ data: { user: user() }, error: null } as never);
    await signInWithApple();
    expect(mockSignInAsync).toHaveBeenCalledWith({ requestedScopes: [0, 1], nonce: "sha256(rawraw)" });
    expect(idToken).toHaveBeenCalledWith({ provider: "apple", token: "tok", nonce: "rawraw" });
  });
  it("cancelled: nothing is sent to Supabase, and it isn't an error", async () => {
    mockSignInAsync.mockRejectedValue({ code: "ERR_REQUEST_CANCELED" });
    await expect(signInWithApple()).resolves.toEqual({ ok: false, cancelled: true });
    expect(idToken).not.toHaveBeenCalled();
  });
  it("no identity token: a message, nothing sent", async () => {
    mockSignInAsync.mockResolvedValue({ identityToken: null });
    await expect(signInWithApple()).resolves.toMatchObject({ ok: false, cancelled: false, message: expect.stringMatching(/token/) });
    expect(idToken).not.toHaveBeenCalled();
  });
  it("Apple unavailable: a message", async () => {
    mockSignInAsync.mockRejectedValue({ code: "ERR_REQUEST_UNKNOWN" });
    await expect(signInWithApple()).resolves.toMatchObject({ ok: false, cancelled: false, message: expect.stringMatching(/email/) });
  });
  it("Supabase refuses: a message", async () => {
    mockSignInAsync.mockResolvedValue({ identityToken: "tok" });
    idToken.mockResolvedValue({ data: { user: null }, error: { message: "bad" } } as never);
    await expect(signInWithApple()).resolves.toMatchObject({ ok: false, message: expect.stringMatching(/Could not finish/) });
  });
  it("an existing account: the name Apple sent is written only where the profile has none", async () => {
    mockSignInAsync.mockResolvedValue({ identityToken: "tok", fullName: { givenName: "Rana", familyName: "Khoury" } });
    idToken.mockResolvedValue({ data: { user: user() }, error: null } as never);
    await expect(signInWithApple()).resolves.toMatchObject({ ok: true, newAccount: false });
    expect(mockUpdate.update).toHaveBeenCalledWith({ name: "Rana Khoury" });
    expect(mockUpdate.is).toHaveBeenCalledWith("name", null);
  });
  it("no name from Apple: nothing is written", async () => {
    mockSignInAsync.mockResolvedValue({ identityToken: "tok", fullName: { givenName: null, familyName: null } });
    idToken.mockResolvedValue({ data: { user: user() }, error: null } as never);
    await signInWithApple();
    expect(mockUpdate.update).not.toHaveBeenCalled();
  });
});

describe("A2: a new account is told, and nothing is written until the person continues", () => {
  it("a new Apple-only account: newAccount, and the name waits for Continue", async () => {
    mockSignInAsync.mockResolvedValue({ identityToken: "tok", fullName: { givenName: "Rana" } });
    idToken.mockResolvedValue({ data: { user: user({ created_at: now }) }, error: null } as never);
    await expect(signInWithApple()).resolves.toEqual({ ok: true, newAccount: true, userId: "u1", name: "Rana", code: null });
    expect(mockUpdate.update).not.toHaveBeenCalled();
    await saveAppleName("u1", "Rana");                              // Continue
    expect(mockUpdate.update).toHaveBeenCalledWith({ name: "Rana" });
  });
  it.each([
    ["created a minute ago", { created_at: new Date(Date.now() - 61_000).toISOString() }, false],
    ["also has email (same-email linking, or an older account)", { created_at: now, identities: [{ provider: "email" }, { provider: "apple" }] }, false],
    ["Apple listed first, plus email", { created_at: now, identities: [{ provider: "apple" }, { provider: "email" }] }, false],
    ["just created, Apple only", { created_at: now }, true],
    ["no creation time", { created_at: undefined }, false],
  ])("%s → %s", (_l, o, expected) => {
    expect(isNewAppleAccount(user(o) as never)).toBe(expected);
  });
});

describe("A1: connect Apple from Profile (L1–L4)", () => {
  const deps = (o: Partial<LinkDeps> = {}): LinkDeps & { link: jest.Mock; credential: jest.Mock } => ({
    currentUser: jest.fn(async () => ({ id: "u1", identities: [{ provider: "email" }] })),
    session: jest.fn(async () => ({ userId: "u1", token: "jwt-u1" })),
    credential: jest.fn(async () => ({ kind: "ok", token: "tok", rawNonce: "raw", name: null })),
    link: jest.fn(async () => ({ error: null })),
    ...o,
  }) as never;

  it("L1: an email account and a new Apple ID: linked, with Apple's token and nonce only", async () => {
    const d = deps();
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: true });
    expect(d.link).toHaveBeenCalledWith({ provider: "apple", token: "tok", nonce: "raw" }, { token: "jwt-u1", forUser: "u1" });
  });
  it("L2: an Apple ID that has its own account: refused, nothing merged, not retried", async () => {
    const d = deps({ link: jest.fn(async () => ({ error: { code: "identity_already_exists" } })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.taken });
    expect(d.link).toHaveBeenCalledTimes(1);
  });
  it("L3: the account already has Apple: refused before Apple's sheet or any call", async () => {
    const d = deps({ currentUser: jest.fn(async () => ({ id: "u1", identities: [{ provider: "email" }, { provider: "apple" }] })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.already });
    expect(d.credential).not.toHaveBeenCalled();
    expect(d.link).not.toHaveBeenCalled();
  });
  it("L4: Apple's sheet cancelled: nothing changes and nothing is said", async () => {
    const d = deps({ credential: jest.fn(async () => ({ kind: "cancelled" as const })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, cancelled: true });
    expect(d.link).not.toHaveBeenCalled();
  });
  it("signed out, or another account signed in, while Apple's sheet was open: nothing is linked", async () => {
    const users = [{ id: "u1", identities: [] }, { id: "u2", identities: [] }];
    const d = deps({ currentUser: jest.fn(async () => users.shift() ?? null) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.signedOut });
    expect(d.link).not.toHaveBeenCalled();
  });
  it("no answer to the link, but the server shows Apple on this account: connected (the server decides, not the request)", async () => {
    const users = [{ id: "u1", identities: [{ provider: "email" }] }, { id: "u1", identities: [{ provider: "email" }] }, { id: "u1", identities: [{ provider: "email" }, { provider: "apple" }] }];
    const d = deps({ currentUser: jest.fn(async () => users.shift() ?? null), link: jest.fn(async () => { throw new TypeError("Network request failed"); }) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: true });
  });
  it("no answer, and the re-read finds a different account (switched meanwhile) with Apple: not claimed as connected here", async () => {
    const users = [{ id: "u1", identities: [] }, { id: "u1", identities: [] }, { id: "u2", identities: [{ provider: "apple" }] }];
    const d = deps({ currentUser: jest.fn(async () => users.shift() ?? null), link: jest.fn(async () => { throw new Error("x"); }) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.unconfirmed, unconfirmed: true });
  });
  it("no answer, and the server shows no Apple: not connected, nothing claimed", async () => {
    const d = deps({ link: jest.fn(async () => ({ error: { code: "unexpected_failure" } })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.failed });
    expect(d.currentUser).toHaveBeenCalledTimes(3);   // before the sheet, after it, and after the uncertain answer
  });
  it("an uncertain answer and the re-read fails too (offline): UNCONFIRMED, never 'nothing was changed'", async () => {
    let n = 0;
    const d = deps({ currentUser: jest.fn(async () => { if (++n > 2) throw new Error("offline"); return { id: "u1", identities: [] }; }), link: jest.fn(async () => ({ error: { code: "x" } })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.unconfirmed, unconfirmed: true });
    expect(LINK_TEXT.unconfirmed).not.toMatch(/Nothing was changed/);
  });
  it("Profile: two taps in the same moment start one link", async () => {
    let release: () => void = () => {};
    const d = deps({ credential: jest.fn(() => new Promise<AppleCredentialT>((r) => { release = () => r({ kind: "cancelled" }); })) });
    const view = await render(<ConnectApple user={{ id: "u1", identities: [] }} deps={d} available={async () => true} />);
    const b = await screen.findByTestId("apple-link-button");
    const press = b.props.onClick ?? b.props.onPress;   // the same handler twice, before React re-renders the busy state
    await act(async () => { press(); press(); });
    await act(async () => { release(); });
    expect(d.credential).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
  it("recheckApple: the server's answer for the same account; anything else stays unknown", async () => {
    const { recheckApple } = jest.requireActual("../lib/appleLink");
    await expect(recheckApple({ currentUser: async () => ({ id: "u1", identities: [{ provider: "apple" }] }) }, "u1")).resolves.toBe("connected");
    await expect(recheckApple({ currentUser: async () => ({ id: "u1", identities: [] }) }, "u1")).resolves.toBe("not_connected");
    await expect(recheckApple({ currentUser: async () => ({ id: "u2", identities: [{ provider: "apple" }] }) }, "u1")).resolves.toBe("unknown");
    await expect(recheckApple({ currentUser: async () => { throw new Error("offline"); } }, "u1")).resolves.toBe("unknown");
  });
  it("Profile: an unconfirmed link offers 'Check again', which settles it from the server", async () => {
    let reads = 0;
    const d = deps({
      currentUser: jest.fn(async () => {
        reads++;
        if (reads === 3) throw new Error("offline");                                  // the re-read after the uncertain link fails
        return { id: "u1", identities: reads >= 4 ? [{ provider: "email" }, { provider: "apple" }] : [{ provider: "email" }] };
      }),
      link: jest.fn(async () => { throw new TypeError("Network request failed"); }),
    });
    await render(<ConnectApple user={{ id: "u1", identities: [{ provider: "email" }] }} deps={d} available={async () => true} />);
    await fireEvent.press(await screen.findByTestId("apple-link-button"));
    expect(await screen.findByText(LINK_TEXT.unconfirmed)).toBeTruthy();
    expect(screen.queryByText(LINK_TEXT.failed)).toBeNull();
    await fireEvent.press(screen.getByTestId("apple-link-recheck"));
    expect(await screen.findByText(LINK_TEXT.done)).toBeTruthy();
    expect(d.link).toHaveBeenCalledTimes(1);                                        // checking again never links again
  });
  it("manual linking off on the server: 'not available yet'", async () => {
    const d = deps({ link: jest.fn(async () => ({ error: { code: "manual_linking_disabled" } })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.off });
  });
  it("linking asks Apple for no name or email (they would not be used)", async () => {
    mockSignInAsync.mockResolvedValue({ identityToken: "tok" });
    const { liveLinkDeps } = jest.requireActual("../lib/appleLink");
    await liveLinkDeps({ getUser: jest.fn(), getSession: jest.fn(), refreshSession: jest.fn() }, { origin: "https://x.example", anonKey: "anon" }).credential();
    expect(mockSignInAsync).toHaveBeenCalledWith({ requestedScopes: [], nonce: "sha256(rawraw)" });
  });

  it("Profile: the button links and says so; refusals are shown; hidden once Apple is connected", async () => {
    const d = deps({ link: jest.fn(async () => ({ error: { code: "identity_already_exists" } })) });
    const r = await render(<ConnectApple user={{ id: "u1", identities: [{ provider: "email" }] }} deps={d} available={async () => true} />);
    await fireEvent.press(await screen.findByTestId("apple-link-button"));
    expect(await screen.findByText(LINK_TEXT.taken)).toBeTruthy();
    d.link.mockResolvedValueOnce({ error: null });
    await fireEvent.press(screen.getByTestId("apple-link-button"));
    expect(await screen.findByText(LINK_TEXT.done)).toBeTruthy();
    expect(screen.queryByTestId("apple-link-button")).toBeNull();
    await r.rerender(<ConnectApple user={{ id: "u1", identities: [{ provider: "apple" }] }} deps={d} available={async () => true} />);
    await r.unmount();
    await render(<ConnectApple user={{ id: "u1", identities: [{ provider: "apple" }] }} deps={d} available={async () => true} />);
    await waitFor(() => expect(screen.queryByTestId("apple-link")).toBeNull());
  });
  it("Profile: not shown where Apple isn't available (Android)", async () => {
    await render(<ConnectApple user={{ id: "u1", identities: [] }} deps={deps()} available={async () => false} />);
    await waitFor(() => expect(screen.queryByTestId("apple-link")).toBeNull());
  });
});

describe("review of #192 (3 Dec, round 2): linking belongs to the account that started it", () => {
  const deps = (o: Partial<LinkDeps> = {}): LinkDeps & { link: jest.Mock; credential: jest.Mock } => ({
    currentUser: jest.fn(async () => ({ id: "u1", identities: [{ provider: "email" }] })),
    session: jest.fn(async () => ({ userId: "u1", token: "jwt-u1" })),
    credential: jest.fn(async () => ({ kind: "ok", token: "tok", rawNonce: "raw", name: null })),
    link: jest.fn(async () => ({ error: null })),
    ...o,
  }) as never;

  /** Presses without waiting for the handler: its answer is held by the test. */
  const tap = async (id: string) => {
    const b = await screen.findByTestId(id);
    await act(async () => { void (b.props.onClick ?? b.props.onPress)(); });
  };

  it("started for one account while another is signed in: refused before Apple's sheet", async () => {
    const d = deps({ currentUser: jest.fn(async () => ({ id: "u2", identities: [] })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.signedOut });
    expect(d.credential).not.toHaveBeenCalled();
    expect(d.link).not.toHaveBeenCalled();
  });

  it("the stored session is another account's by the time the request would leave: nothing is sent", async () => {
    const d = deps({ session: jest.fn(async () => ({ userId: "u2", token: "jwt-u2" })) });
    await expect(connectApple(d, "u1")).resolves.toEqual({ ok: false, message: LINK_TEXT.signedOut });
    expect(d.link).not.toHaveBeenCalled();
  });

  it("the real request carries the initiating account's token, Apple's token and nonce, and link_identity", async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    const auth = {
      getUser: jest.fn(),
      getSession: jest.fn(async () => ({ data: { session: { access_token: "jwt-u2", user: { id: "u2" } } } })),
      refreshSession: jest.fn(async () => ({})),
    };
    const { liveLinkDeps } = jest.requireActual("../lib/appleLink");
    const d = liveLinkDeps(auth, { origin: "https://db.example", anonKey: "anon", fetch: fetchMock });
    await expect(d.link({ provider: "apple", token: "tok", nonce: "raw" }, { token: "jwt-u1", forUser: "u1" })).resolves.toEqual({ error: null });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe("https://db.example/auth/v1/token?grant_type=id_token");
    expect(init.headers.Authorization).toBe("Bearer jwt-u1");          // not the session current now (u2's)
    expect(init.headers.apikey).toBe("anon");
    expect(init.headers["X-Supabase-Api-Version"]).toBe("2024-01-01");   // as supabase-js, so refusals carry a string code
    expect(JSON.parse(init.body as string)).toEqual({ provider: "apple", id_token: "tok", nonce: "raw", link_identity: true });
    expect(auth.refreshSession).not.toHaveBeenCalled();                 // u2's session is never touched for u1's link
  });

  it("after the link, the same account's session is refreshed so its identities include Apple", async () => {
    const auth = {
      getUser: jest.fn(),
      getSession: jest.fn(async () => ({ data: { session: { access_token: "jwt-u1", user: { id: "u1" } } } })),
      refreshSession: jest.fn(async () => ({})),
    };
    const { liveLinkDeps } = jest.requireActual("../lib/appleLink");
    const d = liveLinkDeps(auth, { origin: "https://db.example", anonKey: "anon", fetch: jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })) });
    await d.link({ provider: "apple", token: "tok", nonce: "raw" }, { token: "jwt-u1", forUser: "u1" });
    expect(auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ code: 422, error_code: "identity_already_exists", msg: "x" }, 422, "identity_already_exists"],
    [{ error_code: "manual_linking_disabled" }, 404, "manual_linking_disabled"],
    [null, 500, "http_500"],
  ])("the server's refusal %j is mapped to its code", async (body, status, code) => {
    const { liveLinkDeps } = jest.requireActual("../lib/appleLink");
    const d = liveLinkDeps({ getUser: jest.fn(), getSession: jest.fn(), refreshSession: jest.fn() },
      { origin: "https://db.example", anonKey: "anon", fetch: jest.fn(async () => ({ ok: false, status, json: async () => { if (!body) throw new Error("not json"); return body; } })) });
    await expect(d.link({ provider: "apple", token: "t", nonce: "n" }, { token: "jwt-u1", forUser: "u1" })).resolves.toEqual({ error: { code } });
  });

  it("Profile: while the last link is unconfirmed, Connect is not offered — only Check again", async () => {
    let reads = 0;
    const d = deps({
      currentUser: jest.fn(async () => { if (++reads === 3) throw new Error("offline"); return { id: "u1", identities: [{ provider: "email" }] }; }),
      link: jest.fn(async () => { throw new TypeError("Network request failed"); }),
    });
    await render(<ConnectApple user={{ id: "u1", identities: [{ provider: "email" }] }} deps={d} available={async () => true} />);
    await fireEvent.press(await screen.findByTestId("apple-link-button"));
    expect(await screen.findByText(LINK_TEXT.unconfirmed)).toBeTruthy();
    expect(screen.queryByTestId("apple-link-button")).toBeNull();
    expect(screen.getByTestId("apple-link-recheck")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("apple-link-recheck"));   // the server says: not connected
    expect(await screen.findByText(LINK_TEXT.failed)).toBeTruthy();
    expect(screen.getByTestId("apple-link-button")).toBeTruthy();      // settled: Connect comes back
    expect(d.link).toHaveBeenCalledTimes(1);
  });

  it("Profile: another account signs in while the link is out: its answer is not shown to the new account", async () => {
    let answer: (v: { error: null }) => void = () => {};
    const d = deps({ link: jest.fn(() => new Promise((r) => { answer = r as never; })) });
    const view = await render(<ConnectApple user={{ id: "u1", identities: [{ provider: "email" }] }} deps={d} available={async () => true} />);
    await tap("apple-link-button");
    await waitFor(() => expect(d.link).toHaveBeenCalledTimes(1));
    expect((d.link.mock.calls[0] as unknown[])[1]).toEqual({ token: "jwt-u1", forUser: "u1" });
    await view.rerender(<ConnectApple user={{ id: "u2", identities: [{ provider: "email" }] }} deps={d} available={async () => true} />);
    await act(async () => { answer({ error: null }); });
    expect(screen.queryByText(LINK_TEXT.done)).toBeNull();
    expect(screen.queryByTestId("apple-link-problem")).toBeNull();
    expect(screen.getByTestId("apple-link-button")).toBeTruthy();      // u2's own, idle block
  });

  it("Profile: another account signs in during Check again: the old account's answer is dropped", async () => {
    let reads = 0;
    let release: (u: LinkUser) => void = () => {};
    const d = deps({
      currentUser: jest.fn(() => {
        reads++;
        if (reads === 3) return Promise.reject(new Error("offline"));
        if (reads === 4) return new Promise<LinkUser>((r) => { release = r; });   // Check again, held
        return Promise.resolve({ id: "u1", identities: [{ provider: "email" }] });
      }),
      link: jest.fn(async () => { throw new TypeError("Network request failed"); }),
    });
    const view = await render(<ConnectApple user={{ id: "u1", identities: [{ provider: "email" }] }} deps={d} available={async () => true} />);
    await tap("apple-link-button");
    await tap("apple-link-recheck");
    await view.rerender(<ConnectApple user={{ id: "u2", identities: [{ provider: "email" }] }} deps={d} available={async () => true} />);
    await act(async () => { release({ id: "u1", identities: [{ provider: "apple" }] }); });
    expect(screen.queryByText(LINK_TEXT.done)).toBeNull();
    expect(screen.queryByText(LINK_TEXT.unconfirmed)).toBeNull();      // u1's unconfirmed state is not u2's
    expect(screen.getByTestId("apple-link-button")).toBeTruthy();
  });
});

describe("A3: Apple says the person stopped using Sign in with Apple here", () => {
  const ids = [{ provider: "email" }, { provider: "apple", id: "001.abc", identity_data: { sub: "001.abc" } }];
  const deps = (state: CheckDeps["state"], os = "ios", still = true) => ({ os, state, stillSignedIn: jest.fn(async () => still), signOutHere: jest.fn(async () => {}), tell: jest.fn() });

  it.each(["revoked", "not_found"] as const)("%s: this phone signs out and says why", async (s) => {
    const d = deps(jest.fn(async () => s));
    await expect(checkAppleCredential(ids, d)).resolves.toBe(true);
    expect(d.state).toHaveBeenCalledWith("001.abc");
    expect(d.signOutHere).toHaveBeenCalledTimes(1);
    expect(d.tell).toHaveBeenCalledTimes(1);
  });
  it.each(["authorized", "transferred", "unknown"] as const)("%s: nothing happens", async (s) => {
    const d = deps(jest.fn(async () => s));
    await expect(checkAppleCredential(ids, d)).resolves.toBe(false);
    expect(d.signOutHere).not.toHaveBeenCalled();
  });
  it("Apple can't be asked (offline, error): never signed out on doubt", async () => {
    const d = deps(jest.fn(async () => { throw new Error("offline"); }));
    await expect(checkAppleCredential(ids, d)).resolves.toBe(false);
    expect(d.signOutHere).not.toHaveBeenCalled();
  });
  it("no Apple identity, or not an iPhone: Apple isn't asked", async () => {
    const d1 = deps(jest.fn());
    await checkAppleCredential([{ provider: "email" }], d1);
    expect(d1.state).not.toHaveBeenCalled();
    const d2 = deps(jest.fn(), "android");
    await checkAppleCredential(ids, d2);
    expect(d2.state).not.toHaveBeenCalled();
  });
  it("a late answer about an account no longer signed in here (signed out, or switched) signs nobody out", async () => {
    const d = deps(jest.fn(async () => "revoked" as const), "ios", false);
    await expect(checkAppleCredential(ids, d)).resolves.toBe(false);
    expect(d.stillSignedIn).toHaveBeenCalledTimes(1);
    expect(d.signOutHere).not.toHaveBeenCalled();
    expect(d.tell).not.toHaveBeenCalled();
  });
  it("the account is re-checked only after Apple answers (not before)", async () => {
    const order: string[] = [];
    const d = { ...deps(jest.fn(async () => { order.push("apple"); return "revoked" as const; })), stillSignedIn: jest.fn(async () => { order.push("still"); return true; }) };
    await checkAppleCredential(ids, d);
    expect(order).toEqual(["apple", "still"]);
  });
  it("the Apple user id is the identity's sub (older servers: its id)", () => {
    expect(appleUserId([{ provider: "apple", id: "x", identity_data: { sub: "001.sub" } }])).toBe("001.sub");
    expect(appleUserId([{ provider: "apple", id: "001.id" }])).toBe("001.id");
    expect(appleUserId([{ provider: "google", id: "g" }])).toBeNull();
  });
});

describe("L7: Apple's private relay addresses are ordinary addresses to the app", () => {
  it.each(["abc123@privaterelay.appleid.com", "xyz789@private.icloud.com"])("%s: signs in; the address is neither filtered nor rewritten", async (email) => {
    mockSignInAsync.mockResolvedValue({ identityToken: "tok" });
    idToken.mockResolvedValue({ data: { user: user({ created_at: now, email }) }, error: null } as never);
    await expect(signInWithApple()).resolves.toMatchObject({ ok: true, newAccount: true });
  });
  it("no code in the app filters email domains", () => {
    const files = ["lib/appleAuth.ts", "lib/appleLink.ts", "app/sign-in.tsx", "lib/myProfile.ts"];
    for (const f of files) expect(code(f)).not.toMatch(/privaterelay|icloud\.com|endsWith\(\s*["']@/);
  });
});

describe("L8: no account is ever found by name, phone or email in the sign-in and linking code", () => {
  it.each(["lib/appleAuth.ts", "lib/appleLink.ts", "components/ConnectApple.tsx"])("%s", (f) => {
    const src = code(f);
    expect(src).not.toMatch(/\.(eq|ilike|like|match)\(\s*["'](phone|email|name)["']/);
    expect(src).not.toMatch(/from\(\s*["']profiles["']\)\s*\.select/);
    expect(src).not.toMatch(/\.rpc\(/);
  });
});

describe("deletion after connecting Apple", () => {
  it("an email account that connected Apple is deleted through Apple (revocation), like an Apple-only account", () => {
    const { appleDeletionOn } = jest.requireActual("../lib/appleDeletion");
    expect(appleDeletionOn("1", "ios", { identities: [{ provider: "email" }] })).toBe(false);
    expect(appleDeletionOn("1", "ios", { identities: [{ provider: "email" }, { provider: "apple" }] })).toBe(true);
    expect(appleDeletionOn("1", "ios", { identities: [{ provider: "google" }, { provider: "apple" }] })).toBe(true);
  });
});

import { act, render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Text } from "react-native";

type Listener = (event: string, session: unknown) => void;
const mockAuth = { listener: null as Listener | null, initial: null as unknown, deletion: null as unknown, signOut: jest.fn(async (..._a: unknown[]) => ({ error: null })), rpc: jest.fn(async (..._a: unknown[]) => ({ data: null as unknown, error: null })), headers: [] as string[], bare: false, lazyThen: null as null | jest.Mock };
jest.mock("../lib/supabase", () => ({
  supabase: {
    // a PostgREST builder: lazy, with setHeader (review finding 3: the app requires it); `mockAuth.bare` returns a plain promise
    rpc: (...a: unknown[]) => {
      if (mockAuth.lazyThen) return { then: mockAuth.lazyThen };   // a lazy builder WITHOUT setHeader: runs only if then'ed
      if (mockAuth.bare) return mockAuth.rpc(...a);
      let sent: Promise<unknown> | null = null;
      const run = () => (sent ??= mockAuth.rpc(...a) as Promise<unknown>);
      return { setHeader: (_k: string, v: string) => { mockAuth.headers.push(v); return { then: (f: never, r: never) => run().then(f, r) }; }, then: (f: never, r: never) => run().then(f, r) };
    },
    auth: {
      signOut: (...a: unknown[]) => mockAuth.signOut(...a),
      getSession: jest.fn(async () => ({ data: { session: mockAuth.initial } })),
      onAuthStateChange: jest.fn((cb: Listener) => {
        mockAuth.listener = cb;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      }),
    },
  },
}));

const mockForget = { mark: jest.fn(async (_id: string) => {}), forget: jest.fn(async (_id: string) => true), settle: jest.fn(async (..._a: unknown[]) => ({})) };
jest.mock("../lib/forgetOnPhone", () => ({
  forgetAccountOnPhone: (id: string) => mockForget.forget(id),
  markClosing: (id: string) => mockForget.mark(id),
  settleClosing: (...a: unknown[]) => mockForget.settle(...a),
}));

import { cacheOwnerChanged, SessionProvider, useSession } from "../lib/session";

const session = (id: string) => ({ user: { id }, access_token: "t" });

function Status() {
  const s = useSession();
  return <Text>{s.status}</Text>;
}

async function mount(initial: unknown) {
  mockAuth.initial = initial;
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  qc.setQueryData(["my_agenda"], ["someone's booking"]);
  await render(
    <QueryClientProvider client={qc}>
      <SessionProvider><Status /></SessionProvider>
    </QueryClientProvider>
  );
  const emit = async (event: string, s: unknown) => act(async () => mockAuth.listener!(event, s));
  const cached = () => qc.getQueryData(["my_agenda"]);
  const refill = () => qc.setQueryData(["my_agenda"], ["someone's booking"]);
  return { emit, cached, refill };
}

describe("cacheOwnerChanged", () => {
  it.each([
    [undefined, "a", false], // cold start, reading the stored session
    [undefined, null, false],
    ["a", "a", false], // token refresh
    ["a", null, true], // sign-out, expiry, revocation
    ["a", "b", true], // a different account
    [null, "a", true], // signing in after being signed out
  ])("%s -> %s : %s", (prev, next, expected) => {
    expect(cacheOwnerChanged(prev as string | null | undefined, next as string | null)).toBe(expected);
  });
});

describe("SessionProvider clears cached user data on every auth change", () => {
  it("keeps the cache through a cold start and a token refresh", async () => {
    const { emit, cached } = await mount(session("a"));
    await emit("TOKEN_REFRESHED", session("a"));
    expect(cached()).toEqual(["someone's booking"]);
  });

  it("clears it when the session ends without anyone pressing sign out (expiry or revocation)", async () => {
    const { emit, cached } = await mount(session("a"));
    await emit("SIGNED_OUT", null);
    expect(cached()).toBeUndefined();
  });

  it("clears it when a different account signs in", async () => {
    const { emit, cached } = await mount(session("a"));
    await emit("SIGNED_IN", session("b"));
    expect(cached()).toBeUndefined();
  });

  it("clears what a signed-out visitor browsed when someone signs in", async () => {
    const { emit, cached } = await mount(null);
    await emit("SIGNED_IN", session("a"));
    expect(cached()).toBeUndefined();
  });
});

describe("SessionProvider signs out an account closed elsewhere (M2, 0086)", () => {
  beforeEach(() => {
    mockAuth.signOut.mockClear();
    mockAuth.rpc.mockReset();
    mockAuth.rpc.mockImplementation(async () => ({ data: mockAuth.deletion, error: null }));
  });
  it("cold start with a session for a closed account → signed out on this device", async () => {
    mockAuth.deletion = { status: "closed", closed: true };
    await mount(session("u1"));
    await act(async () => {});
    expect(mockAuth.rpc).toHaveBeenCalledWith("my_account_deletion", {});
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("an open account is left alone; a token refresh for the same person asks nothing", async () => {
    mockAuth.deletion = null;
    const { emit } = await mount(session("u1"));
    await act(async () => {});
    expect(mockAuth.rpc).toHaveBeenCalledTimes(1);
    await emit("TOKEN_REFRESHED", session("u1"));
    expect(mockAuth.rpc).toHaveBeenCalledTimes(1);
    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });
  it("signed out: nothing is asked", async () => {
    await mount(null);
    await act(async () => {});
    expect(mockAuth.rpc).not.toHaveBeenCalled();
  });
  it("the check failing (offline, before 0079) changes nothing", async () => {
    mockAuth.rpc.mockImplementation(async () => { throw new TypeError("Network request failed"); });
    await mount(session("u1"));
    await act(async () => {});
    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });
});

describe("final release gate 5 (8 Dec evening): a delayed 'closed' answer never acts on the account signed in since", () => {
  beforeEach(() => { mockAuth.signOut.mockClear(); mockAuth.rpc.mockReset(); mockForget.forget.mockClear(); mockForget.settle.mockClear(); });
  it("A's check is still in flight when B signs in; A's answer 'closed' arrives: B stays signed in, only A's records are removed, the question went out with A's token", async () => {
    mockAuth.headers.length = 0;
    let answerA: (v: unknown) => void = () => {};
    mockAuth.rpc.mockImplementation((() => new Promise((r) => { answerA = r; })) as never);
    const { emit } = await mount({ user: { id: "A" }, access_token: "token-A" });
    await act(async () => {});
    mockAuth.rpc.mockImplementation(async () => ({ data: null, error: null }));   // B's own check: open
    await emit("SIGNED_IN", { user: { id: "B" }, access_token: "token-B" });
    await act(async () => { answerA({ data: { status: "closed", closed: true }, error: null }); });
    await act(async () => {});
    expect(mockAuth.headers[0]).toBe("Bearer token-A");
    expect(mockAuth.signOut).not.toHaveBeenCalled();                 // B is not signed out by A's answer
    expect(screen.getByText("signed-in")).toBeTruthy();
    expect(mockForget.forget.mock.calls).toEqual([["A"]]);           // A's records only, never B's
  });
  it("no switch: A's 'closed' answer signs A out and removes A's records", async () => {
    mockAuth.rpc.mockImplementation(async () => ({ data: { status: "closed", closed: true }, error: null }));
    await mount({ user: { id: "A" }, access_token: "token-A" });
    await act(async () => {});
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mockForget.forget.mock.calls).toEqual([["A"]]);
  });
  it("signed out at start (the close revoked the session): the closing marker is settled by age only, nothing asked", async () => {
    await mount(null);
    await act(async () => {});
    expect(mockForget.settle).toHaveBeenCalledWith(null, expect.any(Function));
    expect(mockAuth.rpc).not.toHaveBeenCalled();
  });
  it("review finding 3: if the account's own token cannot be applied, nothing is asked, nobody is signed out, nothing is removed", async () => {
    mockAuth.bare = true;   // a client without setHeader
    mockAuth.rpc.mockImplementation(async () => ({ data: { status: "closed", closed: true }, error: null }));
    await mount({ user: { id: "A" }, access_token: "token-A" });
    await act(async () => {});
    mockAuth.bare = false;
    expect(mockAuth.signOut).not.toHaveBeenCalled();
    expect(mockForget.forget).not.toHaveBeenCalled();
  });
  it("review finding 3: a session without an access token: nothing is asked", async () => {
    mockAuth.rpc.mockImplementation(async () => ({ data: { status: "closed", closed: true }, error: null }));
    await mount({ user: { id: "A" } });
    await act(async () => {});
    expect(mockAuth.rpc).not.toHaveBeenCalled();
    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });
  it("review finding 2: closed elsewhere but removing the records failed: a marker is left so the next start retries", async () => {
    mockForget.mark.mockClear(); mockForget.forget.mockImplementationOnce(async () => false);
    mockAuth.rpc.mockImplementation(async () => ({ data: { status: "closed", closed: true }, error: null }));
    await mount({ user: { id: "A" }, access_token: "token-A" });
    await act(async () => {});
    expect(mockForget.mark.mock.calls).toEqual([["A"]]);
  });
  it("review 8 Dec night: an unbound lazy request is never executed (never then'ed or resolved)", async () => {
    const lazy = jest.fn();
    mockAuth.lazyThen = lazy;
    mockForget.forget.mockClear();
    await mount({ user: { id: "A" }, access_token: "token-A" });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    mockAuth.lazyThen = null;
    expect(lazy).not.toHaveBeenCalled();
    expect(mockAuth.signOut).not.toHaveBeenCalled();
    expect(mockForget.forget).not.toHaveBeenCalled();
  });
});

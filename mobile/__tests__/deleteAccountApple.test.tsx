/**
 * E1 (draft, off by default): the Delete account card with the Apple switch ON. The email-code fallback is actually
 * offered when Apple cannot be used (fourth review, point 1), and the switch OFF changes nothing (accountClosing.test).
 */
jest.mock("../lib/supabase", () => ({
  supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getUser: jest.fn(), signInWithOtp: jest.fn(), verifyOtp: jest.fn(), getSession: jest.fn(), setSession: jest.fn() } },
}));
jest.mock("../lib/localSession", () => jest.requireActual("./fixtures/localSession").localSessionMock());
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => ({ status: "signed-in", session: { user: { id: "aaaaaaaa-0000-4000-8000-00000000000a", email: "a@example.com" } } }) }));
const deps = { current: null as unknown };
jest.mock("../lib/appleDeletionNative", () => ({ nativeAppleDeletionDeps: () => deps.current }));

import { Alert, Platform } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { supabase } from "../lib/supabase";
import { DeleteAccount } from "../components/DeleteAccount";
import { CLOSED_TEXT, CLOSED_TITLE, REAUTH_TEXT } from "../lib/accountClosing";
import { REVOCATION_NOTE, type AppleDeletionDeps } from "../lib/appleDeletion";
import { OTHER_ACCOUNT_RESTORED, OTHER_ACCOUNT_SIGNED_OUT, OTHER_ACCOUNT_UNCONFIRMED } from "../lib/sameAccount";

const A = { userId: "aaaaaaaa-0000-4000-8000-00000000000a", accessToken: "token-A-main" };
const SESSION_A = { access_token: "token-A-main", refresh_token: "refresh-A", user: { id: A.userId } };
/** The phone's session store, modelled: A is signed in; a code sign-in replaces it; setSession / signOut as configured. */
type Sess = { access_token: string; refresh_token: string; user: { id: string } } | null;
const store = { current: SESSION_A as Sess, codeUser: A.userId, restoreFails: false, signOutFails: false };
function modelStore() {
  const auth = supabase.auth as unknown as Record<string, jest.Mock>;
  store.current = SESSION_A; store.codeUser = A.userId; store.restoreFails = false; store.signOutFails = false;
  auth.getSession.mockReset().mockImplementation(async () => ({ data: { session: store.current } }));
  auth.verifyOtp.mockReset().mockImplementation(async () => {
    store.current = { access_token: "token-code", refresh_token: "refresh-code", user: { id: store.codeUser } };
    return { data: { user: { id: store.codeUser } }, error: null };
  });
  auth.setSession.mockReset().mockImplementation(async () => {
    if (store.restoreFails) return { error: { message: "refresh_token_not_found" } };
    store.current = SESSION_A; return { error: null };
  });
  auth.signOut.mockReset().mockImplementation(async () => {
    if (store.signOutFails) return { error: { message: "storage" } };
    store.current = null; return { error: null };
  });
}
function appleDeps(deleteAnswer: { status: number; body: unknown }) {
  const posts: { path: string; token: string; body?: Record<string, string> }[] = [];
  let calls = 0;
  const d: AppleDeletionDeps = {
    mainSession: async () => A,
    post: async (path, token, body) => {
      posts.push({ path, token, body });
      if (path === "/api/account/apple-delete/intent") return { status: 200, body: { intent: "intent-for-A" } };
      calls++;
      return calls === 1 ? deleteAnswer : { status: 200, body: { closed: true, revocation: "skipped" } };
    },
    nonce: async () => ({ raw: "r", hashed: "h" }),
    appleSheet: async () => ({ identityToken: "idt", authorizationCode: "code" }),
    freshSignIn: async () => ({ ...A, accessToken: "token-A-fresh", signOut: async () => {} }),
    closedNow: async () => null,
    signOutEverywhere: async () => "done",
  };
  return { d, posts };
}

/** Press once, after the card has finished its previous step (the button is busy until then). */
async function pressOnceReady(id: string) {
  await waitFor(() => expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ busy: false, disabled: false }));
  fireEvent.press(screen.getByTestId(id));
}

describe("Delete account card, Apple switch on", () => {
  const rpc = supabase.rpc as jest.Mock;
  let alert: jest.SpyInstance;
  beforeEach(() => {
    expect(Platform.OS).toBe("ios");   // the jest-expo preset renders as iOS
    process.env.EXPO_PUBLIC_APPLE_DELETION = "1";
    rpc.mockReset();
    rpc.mockImplementation(async () => ({ data: null, error: null }));
    (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: A.userId, email: "a@example.com", identities: [{ provider: "apple" }] } } });
    (supabase.auth.signInWithOtp as jest.Mock).mockResolvedValue({ error: null });
    modelStore();
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });
  afterEach(() => { alert.mockRestore(); delete process.env.EXPO_PUBLIC_APPLE_DELETION; });

  it("Apple's token exchange or keys out of service: the card offers the email code, then deletes with the fallback", async () => {
    const { d, posts } = appleDeps({ status: 503, body: { closed: false, error: "apple_unavailable" } });
    deps.current = d;
    await render(<DeleteAccount />);
    await waitFor(() => expect(supabase.auth.getUser).toHaveBeenCalled());   // the switch check
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    // the email code is offered: sent to the account's own address, and the code field is shown
    expect(await screen.findByText(new RegExp(REAUTH_TEXT))).toBeTruthy();
    expect(supabase.auth.signInWithOtp).toHaveBeenCalledWith({ email: "a@example.com", options: { shouldCreateUser: false } });
    // E7's password confirmation is for password accounts only; an Apple-linked account in the fallback never sees it
    expect(screen.queryByTestId("delete-account-use-password")).toBeNull();
    fireEvent.changeText(screen.getByTestId("delete-account-code"), "123456");
    await pressOnceReady("delete-account-code-confirm");
    await waitFor(() => expect(supabase.auth.verifyOtp).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(posts).toHaveLength(3));
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, `${CLOSED_TEXT}\n\n${REVOCATION_NOTE}`));
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "a@example.com", token: "123456", type: "email" });
    // the fallback call: the app's OWN session (fresh from the email code), the same intent, never close_my_account directly
    expect(posts.at(-1)).toEqual({ path: "/api/account/apple-delete", token: "token-A-main", body: { method: "fallback", intent: "intent-for-A" } });
    expect(rpc).not.toHaveBeenCalledWith("close_my_account", expect.anything());
  });
  async function toFallbackCode() {
    const { d, posts } = appleDeps({ status: 503, body: { closed: false, error: "apple_unavailable" } });
    deps.current = d;
    await render(<DeleteAccount />);
    await waitFor(() => expect(supabase.auth.getUser).toHaveBeenCalled());
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    fireEvent.changeText(await screen.findByTestId("delete-account-code"), "123456");
    await pressOnceReady("delete-account-code-confirm");
    await waitFor(() => expect(supabase.auth.verifyOtp).toHaveBeenCalledTimes(1));
    return posts;
  }
  it("review 29 Nov: a code that signs in a DIFFERENT account never reaches the fallback; the original session is back", async () => {
    store.codeUser = "bbbbbbbb-0000-4000-8000-00000000000b";
    const posts = await toFallbackCode();
    expect(await screen.findByText(OTHER_ACCOUNT_RESTORED)).toBeTruthy();
    expect(posts.map((p) => p.body?.method ?? p.path)).toEqual(["/api/account/apple-delete/intent", "apple"]);   // no "fallback"
    expect(supabase.auth.setSession).toHaveBeenCalledWith({ access_token: "token-A-main", refresh_token: "refresh-A" });
    expect(store.current).toBe(SESSION_A);
    expect(alert).not.toHaveBeenCalledWith(CLOSED_TITLE, expect.anything());
    expect(rpc).not.toHaveBeenCalledWith("close_my_account", expect.anything());
  });
  it("restore fails: the other account is signed out on this phone, and the text says so only because it is confirmed", async () => {
    store.codeUser = "bbbbbbbb-0000-4000-8000-00000000000b"; store.restoreFails = true;
    const posts = await toFallbackCode();
    expect(await screen.findByText(OTHER_ACCOUNT_SIGNED_OUT)).toBeTruthy();
    expect(store.current).toBeNull();
    expect(posts.some((p) => p.body?.method === "fallback")).toBe(false);
  });
  it("restore AND sign-out fail: no false 'signed out' claim, and no fallback", async () => {
    store.codeUser = "bbbbbbbb-0000-4000-8000-00000000000b"; store.restoreFails = true; store.signOutFails = true;
    const posts = await toFallbackCode();
    expect(await screen.findByText(OTHER_ACCOUNT_UNCONFIRMED)).toBeTruthy();
    expect(screen.queryByText(OTHER_ACCOUNT_SIGNED_OUT)).toBeNull();
    expect(store.current?.user.id).toBe("bbbbbbbb-0000-4000-8000-00000000000b");   // what the text describes
    expect(posts.some((p) => p.body?.method === "fallback")).toBe(false);
  });
  it("Apple refusing the code: also offers the email code", async () => {
    deps.current = appleDeps({ status: 422, body: { closed: false, error: "apple_code_rejected" } }).d;
    await render(<DeleteAccount />);
    await waitFor(() => expect(supabase.auth.getUser).toHaveBeenCalled());
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    expect(await screen.findByTestId("delete-account-code")).toBeTruthy();
  });
  it("a closure with revocation done: the plain closed message", async () => {
    deps.current = appleDeps({ status: 200, body: { closed: true, revocation: "done" } }).d;
    await render(<DeleteAccount />);
    await waitFor(() => expect(supabase.auth.getUser).toHaveBeenCalled());
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  });
});

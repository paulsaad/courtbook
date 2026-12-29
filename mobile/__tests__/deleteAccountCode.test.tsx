/**
 * WS9 integration: Profile → Delete account with the dedicated deletion code (EXPO_PUBLIC_DELETION_CODE=1).
 *  - on, server has the routes: confirm → one code request → the code step (no sign-in code, no close yet);
 *    the code closes the account: marker before the close, records forgotten, local sign-out, the closed message;
 *  - on, server without the routes (404): the existing flow, unchanged (close_my_account);
 *  - interrupted close (no answer): the account's state is read; closed → the closed path; open → nothing deleted;
 *  - off: the existing flow, and the code routes are never called.
 */
const order: string[] = [];
const mockPost = jest.fn<Promise<{ status: number; body: unknown } | null>, [string, string, unknown?]>();
const mockFlag = { on: true };
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), getUser: jest.fn(), admin: { signOut: jest.fn() } } } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "A", email: "rana@example.test" } } }) }));
jest.mock("../lib/forgetOnPhone", () => ({
  markClosing: jest.fn(async (id: string) => { order.push(`mark ${id}`); }),
  clearClosing: jest.fn(async (id: string) => { order.push(`clear ${id}`); }),
  forgetAccountOnPhone: jest.fn(async (id: string) => { order.push(`forget ${id}`); return true; }),
}));
jest.mock("../lib/deletionCode", () => ({ ...jest.requireActual("../lib/deletionCode"), deletionCodeOn: () => mockFlag.on }));
jest.mock("../lib/deletionCodeNative", () => ({
  liveDeletionCodeDeps: (before?: () => Promise<void>) => ({
    session: async () => ({ userId: "A", token: "tok-A" }),
    post: async (path: string, token: string, body?: unknown) => { if (body !== undefined && before) await before(); order.push(`post ${path}`); return mockPost(path, token, body); },
  }),
}));
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { supabase } from "../lib/supabase";
import { CLOSED_TEXT, CLOSED_TITLE, CLOSE_FAILED } from "../lib/accountClosing";
import { DELETION_CODE_ROUTES, DELETION_CODE_TEXT as T } from "../lib/deletionCode";
import { DeleteAccount } from "../components/DeleteAccount";

const rpc = supabase.rpc as jest.Mock;
const ok = (data: unknown = null) => ({ data, error: null });
let alert: jest.SpyInstance;
beforeEach(() => {
  order.length = 0; rpc.mockReset(); mockPost.mockReset(); mockFlag.on = true;
  (supabase.auth.signOut as jest.Mock).mockReset().mockImplementation(async () => { (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: null }); return { error: null }; });   // 28 Dec: the local sign-out empties the modelled session
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { access_token: "this-phone", user: { id: "A" } } }, error: null });
  (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: "A", app_metadata: {} } } });
  (supabase.auth.admin.signOut as jest.Mock).mockResolvedValue({ error: null });
  rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); return fn === "my_account_deletion" ? ok(null) : ok({ status: "closing" }); });
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
});
afterEach(() => alert.mockRestore());
const confirm = async () => {
  await render(<DeleteAccount />);
  await fireEvent.press(await screen.findByTestId("delete-account-request"));
  await alert.mock.calls[0][2][1].onPress();
};
const enter = async (code: string) => {
  await fireEvent.changeText(await screen.findByTestId("deletion-code-input"), code);
  await fireEvent.press(screen.getByTestId("deletion-code-confirm"));
};

it("on: one code request, then the code step; nothing closed yet, no sign-in code", async () => {
  mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } });
  await confirm();
  expect(await screen.findByTestId("deletion-code-step")).toBeTruthy();
  expect(order).toEqual(["rpc my_account_deletion", `post ${DELETION_CODE_ROUTES.request}`]);
  expect(order).not.toContain("mark A");
  expect(screen.queryByTestId("delete-account-code")).toBeNull();   // the old sign-in-code field
});

it("the code closes the account: marker before the close, then forgotten, local sign-out, closed message", async () => {
  mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce({ status: 200, body: { closed: true, handovers: 0, appleRevoked: false } });
  await confirm();
  await enter("123456");
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  const sent = order.indexOf(`post ${DELETION_CODE_ROUTES.close}`);
  expect(order.indexOf("mark A")).toBeLessThan(sent);
  expect(order.slice(sent)).toEqual(expect.arrayContaining(["forget A", "clear A"]));
  expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(order).not.toContain("rpc close_my_account");
});

it("refused by the server (admin): nothing deleted, the marker cleared, the reason shown", async () => {
  mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce({ status: 409, body: { reason: "admin_role" } });
  await confirm();
  await enter("123456");
  expect(await screen.findByText(/Admin accounts can't be deleted here/)).toBeTruthy();
  expect(order).toContain("clear A");
  expect(order).not.toContain("forget A");
});

it("interrupted close (no answer), the account is closed: the closed path", async () => {
  mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce(null);
  rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); const n = order.filter((o) => o === "rpc my_account_deletion").length; return fn === "my_account_deletion" ? ok(n > 1 ? { status: "closed", closed: true } : null) : ok(null); });   // the server always names the status
  await confirm();
  await enter("123456");
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  expect(order).toContain("forget A");
});

it("interrupted close, the account is still open: nothing was deleted, said so, marker cleared", async () => {
  mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce(null);
  await confirm();
  await enter("123456");
  expect(await screen.findByText(CLOSE_FAILED)).toBeTruthy();
  expect(order).toContain("clear A");
  expect(order).not.toContain("forget A");
});

it("on, but the server has no code routes (404): the existing flow, unchanged", async () => {
  mockPost.mockResolvedValueOnce({ status: 404, body: null });
  await confirm();
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  expect(order).toContain("rpc close_my_account");
  expect(screen.queryByTestId("deletion-code-step")).toBeNull();
});

it("on, the code could not be sent: the reason, nothing closed", async () => {
  mockPost.mockResolvedValueOnce({ status: 502, body: { reason: "send_failed" } });
  await confirm();
  expect(await screen.findByText(T.sendFailed)).toBeTruthy();
  expect(order).not.toContain("rpc close_my_account");
  expect(order).not.toContain("mark A");
});

it("off: the existing flow; the code routes are never called", async () => {
  mockFlag.on = false;
  await confirm();
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  expect(mockPost).not.toHaveBeenCalled();
  expect(order).toContain("rpc close_my_account");
});

describe("Apple 5.1.1(v): an Apple-linked account closed with the code", () => {
  const { REVOCATION_NOTE } = jest.requireActual("../lib/appleDeletion") as typeof import("../lib/appleDeletion");
  const appleUser = () => (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: "A", app_metadata: {}, identities: [{ provider: "email" }, { provider: "apple" }] } } });
  it("revocation not confirmed (appleRevoked false): the closed message says how to remove the app from the Apple ID", async () => {
    appleUser();
    mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce({ status: 200, body: { closed: true, handovers: 0, appleRevoked: false } });
    await confirm();
    await enter("123456");
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, `${CLOSED_TEXT}\n\n${REVOCATION_NOTE}`));
  });
  it("revocation confirmed by the server (stored token revoked): no note", async () => {
    appleUser();
    mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce({ status: 200, body: { closed: true, handovers: 0, appleRevoked: true } });
    await confirm();
    await enter("123456");
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  });
  it("an interrupted close found closed afterwards counts as unconfirmed: the note is shown", async () => {
    appleUser();
    rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); const n = order.filter((o) => o === "rpc my_account_deletion").length; return fn === "my_account_deletion" ? ok(n > 1 ? { status: "closed", closed: true } : null) : ok(null); });   // the server always names the status
    mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce(null);
    await confirm();
    await enter("123456");
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, `${CLOSED_TEXT}\n\n${REVOCATION_NOTE}`));
  });
});

describe("Main dev/117 contract (26 Dec): server appleLinked, relay_not_ready", () => {
  const { REVOCATION_NOTE } = jest.requireActual("../lib/appleDeletion") as typeof import("../lib/appleDeletion");
  it("the server says appleLinked (the phone's user record has no Apple identity): the note still shows when not revoked", async () => {
    mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce({ status: 200, body: { closed: true, handovers: 0, appleLinked: true, appleRevoked: false } });
    await confirm();
    await enter("123456");
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, `${CLOSED_TEXT}\n\n${REVOCATION_NOTE}`));
  });
  it("the server says appleLinked false: no note, even if the phone thought otherwise", async () => {
    (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: "A", app_metadata: {}, identities: [{ provider: "apple" }] } } });
    mockPost.mockResolvedValueOnce({ status: 200, body: { sent: true } }).mockResolvedValueOnce({ status: 200, body: { closed: true, handovers: 0, appleLinked: false, appleRevoked: false } });
    await confirm();
    await enter("123456");
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  });
  it("30 Dec (Main, Paul): on the pending-deletion screen the relay step never offers a second 24-hour request; Go back only leaves it", async () => {
    const { RELAY_TEXT, RELAY_TEXT_PENDING } = jest.requireActual("../lib/deletionCode") as typeof import("../lib/deletionCode");
    rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); return fn === "my_account_deletion" ? ok({ status: "requested", requested_at: "2026-12-30T08:00:00Z" }) : ok({ status: "closing" }); });
    mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
    await render(<DeleteAccount nowOnly />);
    await fireEvent.press(await screen.findByTestId("delete-account-request"));
    await alert.mock.calls[0][2][1].onPress();
    expect(await screen.findByText(RELAY_TEXT_PENDING)).toBeTruthy();
    expect(screen.queryByText(RELAY_TEXT)).toBeNull();
    expect(screen.queryByTestId("delete-account-relay-24h")).toBeNull();
    expect(screen.getByTestId("delete-account-relay-code")).toBeTruthy();
    await fireEvent.press(screen.getByText("Go back"));
    expect(screen.queryByTestId("delete-account-relay")).toBeNull();
    expect(order).not.toContain("rpc request_account_deletion");
    expect(order).not.toContain("rpc cancel_account_deletion");
    expect(order).not.toContain("rpc close_my_account");
  });
  it("relay_not_ready (Main 5bad5d77): no code step; a choice: a sign-in code, or delete in 24 hours", async () => {
    const { RELAY_TEXT } = jest.requireActual("../lib/deletionCode") as typeof import("../lib/deletionCode");
    mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
    await confirm();
    expect(await screen.findByText(RELAY_TEXT)).toBeTruthy();
    expect(screen.queryByTestId("deletion-code-step")).toBeNull();
    expect(order).not.toContain("rpc close_my_account");          // nothing closed until the person chooses
    rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); return fn === "request_account_deletion" ? ok({ status: "requested", requested_at: "2026-12-26T10:00:00Z" }) : ok(null); });
    await fireEvent.press(screen.getByTestId("delete-account-relay-24h"));
    // 26 Dec (Paul, Main 0ece1718): its own confirmation first; nothing is requested before confirming
    expect(await screen.findByTestId("delete-account-grace")).toBeTruthy();
    expect(order).not.toContain("rpc request_account_deletion");
    await fireEvent.press(screen.getByTestId("delete-account-grace-confirm"));
    await waitFor(() => expect(order).toContain("rpc request_account_deletion"));
    expect(rpc).toHaveBeenCalledWith("request_account_deletion", { p_via: "app" });
    expect(await screen.findByTestId("delete-account-keep")).toBeTruthy();   // the existing 'requested' state, Keep my account
    const { graceRequestText } = jest.requireActual("../lib/accountClosing") as typeof import("../lib/accountClosing");
    expect(screen.getByText(graceRequestText("2026-12-26T10:00:00Z"))).toBeTruthy();   // the 24-hour wording, not the older app's
    expect(order).not.toContain("rpc close_my_account");
  });
  it("the 24-hour confirmation (Main 0ece1718, word for word): locked at once, scheduled, can take longer, cancellable, every warning", async () => {
    const dc = jest.requireActual("../lib/deletionCode") as typeof import("../lib/deletionCode");
    const ac = jest.requireActual("../lib/accountClosing") as typeof import("../lib/accountClosing");
    expect(dc.GRACE_CONFIRM_TITLE).toBe("Delete your account after 24 hours?");
    expect(dc.GRACE_CONFIRM_TEXT).toBe("Your account is locked straight away: you can't make bookings, join games or send messages. Its deletion is " +
      "scheduled for 24 hours from now and can take longer to complete. Until it is processed, you can cancel the request " +
      "with \"Keep my account\". Once it is processed, it can't be undone. " + ac.CONFIRM_EFFECTS);
    expect(dc.GRACE_CONFIRM_BUTTON).toBe("Lock my account and request deletion");
    expect(dc.GRACE_BUTTON).toBe("Delete my account after 24 hours…");
    expect(ac.CONFIRM_TEXT).toBe("You'll be signed out straight away and can't undo this. " + ac.CONFIRM_EFFECTS);
    for (const t of [dc.RELAY_TEXT, dc.GRACE_BUTTON, dc.GRACE_CONFIRM_TEXT, ac.graceRequestText("2026-12-26T10:00:00Z"), ac.graceRequestText(null), ac.legacyRequestText(null)])
      expect(t).not.toMatch(/within (24 hours|a day)|in 24 hours/i);
    expect(ac.graceRequestText("2026-12-26T10:00:00Z")).toMatch(/scheduled for after 27 December at 12:00 \(Beirut time\) and can take longer to complete/);
    mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
    await confirm();
    await fireEvent.press(await screen.findByTestId("delete-account-relay-24h"));
    expect(await screen.findByText(dc.GRACE_CONFIRM_TITLE)).toBeTruthy();
    expect(screen.getByText(dc.GRACE_CONFIRM_LEAD)).toBeTruthy();
    expect(screen.getByText(ac.CONFIRM_EFFECTS)).toBeTruthy();
    expect(screen.getByText(dc.GRACE_CONFIRM_BUTTON)).toBeTruthy();
  });
  describe("Main's review 26 Dec: a failed 24-hour request never claims more than the database recorded", () => {
    const fail = (stateAfter: "requested" | "none" | "unreadable") => rpc.mockImplementation(async (fn: string) => {
      order.push(`rpc ${fn}`);
      if (fn === "request_account_deletion") return { data: null, error: { message: "account_closed" } };
      if (fn === "my_account_deletion") {
        const n = order.filter((o) => o === "rpc my_account_deletion").length;
        if (n === 1) return ok(null);   // the screen's first read
        return stateAfter === "requested" ? ok({ status: "requested", requested_at: "2026-12-26T10:00:00Z" })
          : stateAfter === "none" ? ok(null) : { data: null, error: { message: "network" } };
      }
      return ok(null);
    });
    const open24 = async () => {
      mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
      await confirm();
      await fireEvent.press(await screen.findByTestId("delete-account-relay-24h"));
      await fireEvent.press(await screen.findByTestId("delete-account-grace-confirm"));
    };
    it("nothing recorded: 'nothing was changed', still on the confirmation", async () => {
      fail("none"); await open24();
      const { CLOSE_FAILED } = jest.requireActual("../lib/accountClosing");
      expect(await screen.findByText(CLOSE_FAILED)).toBeTruthy();
      expect(screen.getByTestId("delete-account-grace")).toBeTruthy();
      expect(screen.queryByTestId("delete-account-keep")).toBeNull();
    });
    it("the request was recorded although its answer failed: the requested state, as the database says", async () => {
      fail("requested"); await open24();
      expect(await screen.findByTestId("delete-account-keep")).toBeTruthy();
    });
    // Main M3 (27 Dec): the recovery is bound to the account that asked (A)
    // Paul A2 (27 Dec night): the 24-hour request is sent only for the account the screen opened with
    const toB = () => (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { access_token: "b", user: { id: "B" } } }, error: null });
    const openPanel = async () => {
      mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
      await confirm();
      await fireEvent.press(await screen.findByTestId("delete-account-relay-24h"));
    };
    it("B signed in before the request is sent: nothing sent, ACCOUNT_CHANGED", async () => {
      fail("none");
      await openPanel();
      toB();
      await fireEvent.press(await screen.findByTestId("delete-account-grace-confirm"));
      const { ACCOUNT_CHANGED } = jest.requireActual("../lib/accountClosing");
      expect(await screen.findByText(ACCOUNT_CHANGED)).toBeTruthy();
      expect((supabase.rpc as jest.Mock).mock.calls.map((c) => c[0])).not.toContain("request_account_deletion");
    });
    it("B signed in while the request was out: nothing of either account is shown (no request, no 'nothing changed')", async () => {
      fail("requested");
      await openPanel();
      let n = 0;
      (supabase.auth.getSession as jest.Mock).mockImplementation(async () => (n++ === 0
        ? { data: { session: { access_token: "this-phone", user: { id: "A" } } }, error: null }
        : { data: { session: { access_token: "b", user: { id: "B" } } }, error: null }));
      await fireEvent.press(await screen.findByTestId("delete-account-grace-confirm"));
      await waitFor(() => expect((supabase.rpc as jest.Mock).mock.calls.map((c) => c[0])).toContain("request_account_deletion"));
      // Main correction 1: the request went out with A's own token, though B was signed in by then
      const { bearers } = jest.requireActual("./fixtures/builderRpc") as { bearers: string[] };
      expect(bearers[bearers.length - 1]).toBe("this-phone");
      expect(bearers).not.toContain("b");
      const { CLOSE_FAILED } = jest.requireActual("../lib/accountClosing");
      const { GRACE_UNKNOWN } = jest.requireActual("../lib/deletionCode");
      expect(screen.queryByTestId("delete-account-keep")).toBeNull();
      expect(screen.queryByText(CLOSE_FAILED)).toBeNull();
      expect(screen.queryByText(GRACE_UNKNOWN)).toBeNull();
    });
    it("read as A, but Auth confirms B: not 'nothing was changed'", async () => {
      fail("none");
      (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: "B", app_metadata: {} } } });
      await open24();
      const { GRACE_UNKNOWN } = jest.requireActual("../lib/deletionCode");
      expect(await screen.findByText(GRACE_UNKNOWN)).toBeTruthy();
    });
    it("can't read the state: neither 'requested' nor 'nothing changed'", async () => {
      fail("unreadable"); await open24();
      const { GRACE_UNKNOWN } = jest.requireActual("../lib/deletionCode");
      expect(await screen.findByText(GRACE_UNKNOWN)).toBeTruthy();
      expect(screen.queryByTestId("delete-account-keep")).toBeNull();
    });
  });
  it("A8 (Main b9668a9f): a club team member refused by the 24-hour route is told plainly that nothing was requested", async () => {
    rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); return fn === "request_account_deletion" ? { data: null, error: { message: "staff_role" } } : ok(null); });
    mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
    await confirm();
    await fireEvent.press(await screen.findByTestId("delete-account-relay-24h"));
    await fireEvent.press(await screen.findByTestId("delete-account-grace-confirm"));
    const { GRACE_STAFF } = jest.requireActual("../lib/deletionCode");
    expect(await screen.findByText(GRACE_STAFF)).toBeTruthy();
    expect(GRACE_STAFF).toBe("Club team members can't use the 24-hour request, so nothing was requested. Send yourself a sign-in code instead, or contact MatchSlot support.");
    expect(screen.queryByTestId("delete-account-keep")).toBeNull();
    expect(screen.queryByText(/club role changed while we were closing/)).toBeNull();
  });
  it("'Keep my account' on the 24-hour confirmation requests nothing and closes nothing", async () => {
    mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
    await confirm();
    await fireEvent.press(await screen.findByTestId("delete-account-relay-24h"));
    await fireEvent.press(await screen.findByTestId("delete-account-grace-keep"));
    await waitFor(() => expect(screen.queryByTestId("delete-account-grace")).toBeNull());
    expect(screen.queryByTestId("delete-account-relay")).toBeNull();
    expect(order).not.toContain("rpc request_account_deletion");
    expect(order).not.toContain("rpc close_my_account");
    expect(screen.getByTestId("delete-account-request")).toBeTruthy();
  });
  it("relay_not_ready, then 'Send a sign-in code': the existing flow (close_my_account, which asks for a code when needed)", async () => {
    mockPost.mockResolvedValueOnce({ status: 409, body: { reason: "relay_not_ready", apple: true, fallback: "request_24h" } });
    await confirm();
    await fireEvent.press(await screen.findByTestId("delete-account-relay-code"));
    await waitFor(() => expect(order).toContain("rpc close_my_account"));
  });
});

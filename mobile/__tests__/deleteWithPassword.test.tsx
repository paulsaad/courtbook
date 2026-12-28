/**
 * E7: the store-reviewer account (password sign-in) cannot read the emailed code, so when deletion asks for a recent
 * sign-in it can confirm with its password instead. Apple and Google reviewers test deletion (Apple 5.1.1(v)).
 * The password sign-in is a fresh sign-in of the same account; the database's 10-minute rule decides as before.
 */
jest.mock("../lib/supabase", () => ({
  supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), admin: { signOut: jest.fn() }, getUser: jest.fn(), signInWithOtp: jest.fn(), verifyOtp: jest.fn(), signInWithPassword: jest.fn(), setSession: jest.fn() } },
}));
jest.mock("../lib/localSession", () => jest.requireActual("./fixtures/localSession").localSessionMock());
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "me@example.com" } } }) }));

import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { supabase } from "../lib/supabase";
import { CLOSED_TEXT, CLOSED_TITLE, REAUTH_UNREACHABLE, OTHER_ACCOUNT_RESTORED, OTHER_ACCOUNT_SIGNED_OUT, OTHER_ACCOUNT_UNCONFIRMED, passwordAndClose } from "../lib/accountClosing";
import { DeleteAccount } from "../components/DeleteAccount";

const ok = (data: unknown = null) => ({ data, error: null });
const err = (message: string) => ({ data: null, error: { message } });
const OWN = { access_token: "this-phone", refresh_token: "this-phone-refresh", user: { id: "me" } };
const signedIn = (id = "me") => ({ data: { user: { id } }, error: null });
/**
 * The password side of supabase.auth, with the phone's session store modelled: OWN ("me") is signed in; a successful
 * password sign-in replaces it; setSession puts a session back; signOut empties it. `fail` makes those two fail.
 */
const pwAuth = (signIn: () => Promise<unknown>, fail: { restore?: boolean; signOut?: "error" | "throw" | "ignored" } = {}) => {
  let current: { access_token: string; refresh_token: string; user?: { id: string } | null } | null = OWN;
  const a = {
    getSession: jest.fn(async () => ({ data: { session: current } })),
    signInWithPassword: jest.fn(async () => {
      const r = (await signIn()) as { data?: { user?: { id: string } | null } | null; error: unknown };
      if (!r.error) current = { access_token: "other", refresh_token: "other-refresh", user: r.data?.user ?? null };
      return r;
    }) as jest.Mock,
    setSession: jest.fn(async () => { if (fail.restore) return { error: { message: "refresh_token_not_found" } }; current = OWN; return { error: null }; }),
    signOut: jest.fn(async () => {
      if (fail.signOut === "throw") throw new TypeError("Network request failed");
      if (fail.signOut === "error") return { error: { message: "storage" } };
      if (fail.signOut !== "ignored") current = null;
      return { error: null };
    }),
    current: () => current,
  };
  return a;
};
const phoneAuth = () => {
  let gone = false;   // 28 Dec: the owner-bound local removal, modelled
  return {
    getSession: jest.fn(async () => ({ data: { session: gone ? null : OWN }, error: null })),
    admin: { signOut: jest.fn(async () => ({ error: null })) },
    signOut: jest.fn(async () => ({ error: null })),
    forgetLocal: jest.fn(async (id: string) => (gone ? "absent" as const : OWN.user.id === id ? ((gone = true), "removed" as const) : "other" as const)),
  };
};

describe("passwordAndClose", () => {
  it("signs in again with the account's own address and password, then the ordinary close", async () => {
    const pw = pwAuth(async () => signedIn());
    const rpc = jest.fn(async () => ok({ status: "closing" }));
    const auth = phoneAuth();
    await expect(passwordAndClose(pw, rpc, auth, "review@courtbook.app", "s3cret")).resolves.toEqual({ ok: true });
    expect(pw.signInWithPassword).toHaveBeenCalledWith({ email: "review@courtbook.app", password: "s3cret" });
    expect(rpc).toHaveBeenCalledWith("close_my_account", { p_via: "app" }, "this-phone");   // sent with this account's own token
    expect(pw.signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);
    expect(auth.admin.signOut).toHaveBeenCalledWith("this-phone", "global");
  });
  it("a wrong password (or an account without one) closes nothing, with the fixed text", async () => {
    const pw = pwAuth(async () => ({ data: { user: null }, error: { message: "Invalid login credentials", status: 400, code: "invalid_credentials" } }));
    const rpc = jest.fn();
    await expect(passwordAndClose(pw, rpc, phoneAuth(), "p@example.com", "x")).resolves.toEqual({ ok: false, message: "That email and password don't match." });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("a network failure closes nothing", async () => {
    const pw = pwAuth(async () => { throw new TypeError("Network request failed"); });
    const rpc = jest.fn();
    await expect(passwordAndClose(pw, rpc, phoneAuth(), "p@example.com", "x")).resolves.toEqual({ ok: false, message: expect.stringMatching(/connection/) });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("the database still decides: a refusal after the password is shown, not overridden", async () => {
    const pw = pwAuth(async () => signedIn());
    await expect(passwordAndClose(pw, async () => err("staff_role"), phoneAuth(), "s@example.com", "x")).resolves.toEqual({ ok: false, message: expect.stringMatching(/club role changed while we were closing your account, so nothing was changed\. Please try again\./) });
  });
  it("review 29 Nov: a password that signs in a DIFFERENT account closes nothing, and the original session is put back", async () => {
    const pw = pwAuth(async () => signedIn("someone-else"));
    const rpc = jest.fn();
    const auth = phoneAuth();
    await expect(passwordAndClose(pw, rpc, auth, "review@courtbook.app", "s3cret")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_RESTORED });
    expect(pw.current()).toBe(OWN);                          // confirmed: the original account again
    expect(rpc).not.toHaveBeenCalled();                      // neither account is closed
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(pw.setSession).toHaveBeenCalledWith({ access_token: "this-phone", refresh_token: "this-phone-refresh" });
    expect(pw.signOut).not.toHaveBeenCalled();
  });
  it("a sign-in that returns no user is treated the same: nothing closed, the original session put back", async () => {
    const pw = pwAuth(async () => ({ data: { user: null }, error: null }));
    const rpc = jest.fn();
    await expect(passwordAndClose(pw, rpc, phoneAuth(), "review@courtbook.app", "s3cret")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_RESTORED });
    expect(rpc).not.toHaveBeenCalled();
    expect(pw.setSession).toHaveBeenCalled();
  });
  it("if the original session can't be put back, the other account is signed out on this phone, and that is confirmed", async () => {
    const pw = pwAuth(async () => signedIn("someone-else"), { restore: true });
    const rpc = jest.fn();
    await expect(passwordAndClose(pw, rpc, phoneAuth(), "review@courtbook.app", "s3cret")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_SIGNED_OUT });
    expect(rpc).not.toHaveBeenCalled();
    expect(pw.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(pw.current()).toBeNull();
  });
  it.each([["returns an error", "error"], ["throws", "throw"], ["reports success but the session is still there", "ignored"]] as const)(
    "review 29 Nov: if that sign-out %s, it does NOT claim the phone is signed out", async (_label, how) => {
      const pw = pwAuth(async () => signedIn("someone-else"), { restore: true, signOut: how });
      const rpc = jest.fn();
      await expect(passwordAndClose(pw, rpc, phoneAuth(), "review@courtbook.app", "s3cret")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_UNCONFIRMED });
      expect(rpc).not.toHaveBeenCalled();
      expect(pw.current()?.user).toEqual({ id: "someone-else" });   // the state the text describes
    });
  it("a restore that reports success but leaves the other account signed in is not believed: it signs out, then confirms", async () => {
    const pw = pwAuth(async () => signedIn("someone-else"));
    pw.setSession.mockResolvedValue({ error: null } as never);              // claims success, changes nothing
    await expect(passwordAndClose(pw, jest.fn(), phoneAuth(), "review@courtbook.app", "s3cret")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_SIGNED_OUT });
    expect(pw.current()).toBeNull();
  });
  it("with no signed-in account to compare against, no password sign-in is attempted and nothing is closed", async () => {
    const pw = pwAuth(async () => signedIn());
    pw.getSession.mockResolvedValue({ data: { session: null } } as never);   // nobody signed in
    const rpc = jest.fn();
    await expect(passwordAndClose(pw, rpc, phoneAuth(), "review@courtbook.app", "s3cret")).resolves.toEqual({ ok: false, message: expect.stringMatching(/sign in again/) });
    expect(pw.signInWithPassword).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("the Delete account card, code step", () => {
  const rpc = supabase.rpc as jest.Mock;
  const a = supabase.auth as unknown as Record<string, jest.Mock> & { admin: { signOut: jest.Mock } };
  let alert: jest.SpyInstance;
  let closes = 0;
  beforeEach(() => {
    closes = 0;
    for (const k of ["signOut", "getSession", "getUser", "signInWithOtp", "verifyOtp", "signInWithPassword", "setSession"]) a[k].mockReset();
    a.setSession.mockResolvedValue({ error: null });
    a.admin.signOut.mockReset().mockResolvedValue({ error: null });
    a.signOut.mockResolvedValue({ error: null });
    a.getSession.mockResolvedValue({ data: { session: OWN }, error: null });
    a.getUser.mockResolvedValue({ data: { user: { email: "review@courtbook.app" } } });
    a.signInWithOtp.mockResolvedValue({ error: null });
    // the first close is refused (signed in too long ago); after a fresh sign-in it succeeds
    rpc.mockReset().mockImplementation(async (fn: string) => {
      if (fn === "my_account_deletion") return ok(null);
      closes += 1;
      return closes === 1 ? err("reauth_required") : ok({ status: "closing" });
    });
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });
  afterEach(() => alert.mockRestore());

  const notBusy = (id: string) => waitFor(() => expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ busy: false }));
  it("review 30 Nov: getUser rejecting when a recent sign-in is needed: not left busy, a retry message, and retrying works", async () => {
    // the database keeps refusing until there is a recent sign-in (as on the server)
    rpc.mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? ok(null) : (closes += 1, err("reauth_required"))));
    await render(<DeleteAccount />);
    a.getUser.mockRejectedValueOnce(new TypeError("Network request failed"));   // when the code is asked for
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    expect(await screen.findByText(REAUTH_UNREACHABLE)).toBeTruthy();
    await notBusy("delete-account-request");
    expect(a.signInWithOtp).not.toHaveBeenCalled();
    expect(closes).toBe(1);                                            // refused by the database: no recent sign-in
    fireEvent.press(screen.getByTestId("delete-account-request"));    // retry, the network is back
    void alert.mock.calls[1][2][1].onPress();
    await screen.findByTestId("delete-account-code");
    await screen.findByTestId("delete-account-use-password");
    expect(a.signInWithOtp).toHaveBeenCalledTimes(1);
    expect(closes).toBe(2);                                            // both refused: nothing closed without a fresh sign-in
  });
  it("review 30 Nov: a call throwing (network) ends the busy state; the person can retry (Keep my account)", async () => {
    let cancels = 0;
    rpc.mockImplementation(async (fn: string) => {
      if (fn === "my_account_deletion") return ok({ status: "requested", requested_at: "2026-11-29T10:00:00Z" });
      if (fn === "cancel_account_deletion") { cancels += 1; if (cancels === 1) throw new TypeError("Network request failed"); return ok(null); }
      return ok(null);
    });
    await render(<DeleteAccount />);
    fireEvent.press(await screen.findByTestId("delete-account-keep"));
    expect(await screen.findByText(REAUTH_UNREACHABLE)).toBeTruthy();
    await notBusy("delete-account-keep");
    fireEvent.press(screen.getByTestId("delete-account-keep"));          // retry
    await waitFor(() => expect(cancels).toBe(2));
    await waitFor(() => expect(screen.queryByTestId("delete-account-keep")).toBeNull());   // the request was withdrawn
  });

  async function toCodeStep() {
    await render(<DeleteAccount />);
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    await screen.findByTestId("delete-account-code");
  }

  it("offers the password option next to the code; confirming with it closes the account", async () => {
    a.signInWithPassword.mockResolvedValue(signedIn());
    await toCodeStep();
    expect(screen.queryByTestId("delete-account-password")).toBeNull();
    await fireEvent.press(screen.getByTestId("delete-account-use-password"));
    const field = await screen.findByTestId("delete-account-password");
    expect(field.props.secureTextEntry).toBe(true);
    await fireEvent.changeText(field, "s3cret");
    await fireEvent.press(screen.getByTestId("delete-account-password-confirm"));
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
    expect(a.signInWithPassword).toHaveBeenCalledWith({ email: "review@courtbook.app", password: "s3cret" });
    expect(closes).toBe(2);
  });

  // review 29 Nov: the password option must not depend on the email code being sent
  async function toReauthStep() {
    await render(<DeleteAccount />);
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    await screen.findByTestId("delete-account-use-password");
  }
  const failures: [string, () => void][] = [
    ["email delivery fails", () => a.signInWithOtp.mockResolvedValue({ error: { message: "Error sending magic link email", status: 500 } })],
    ["the code request is rate-limited", () => a.signInWithOtp.mockResolvedValue({ error: { message: "email rate limit exceeded", status: 429, code: "over_email_send_rate_limit" } })],
    ["the network drops while sending", () => a.signInWithOtp.mockRejectedValue(new TypeError("Network request failed"))],
  ];
  for (const [what, arrange] of failures) {
    it(`${what}: the password option is still offered and deletes the account`, async () => {
      arrange();
      a.signInWithPassword.mockResolvedValue(signedIn());
      await toReauthStep();
      expect(screen.getByTestId("delete-account-reauth-unsent")).toBeTruthy();
      expect(screen.queryByTestId("delete-account-code")).toBeNull();          // no code was sent, so no code field
      expect(screen.getByText(/couldn't send the code just now/)).toBeTruthy();
      await fireEvent.press(screen.getByTestId("delete-account-use-password"));
      await fireEvent.changeText(await screen.findByTestId("delete-account-password"), "s3cret");
      await fireEvent.press(screen.getByTestId("delete-account-password-confirm"));
      await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
      expect(a.signInWithPassword).toHaveBeenCalledWith({ email: "review@courtbook.app", password: "s3cret" });
      expect(closes).toBe(2);
    });
  }
  it("email failed and the password is wrong: fixed text, nothing closed, the step stays", async () => {
    failures[1][1]();
    a.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { message: "Invalid login credentials", status: 400, code: "invalid_credentials" } });
    await toReauthStep();
    await fireEvent.press(screen.getByTestId("delete-account-use-password"));
    await fireEvent.changeText(await screen.findByTestId("delete-account-password"), "wrong");
    await fireEvent.press(screen.getByTestId("delete-account-password-confirm"));
    expect(await screen.findByText("That email and password don't match.")).toBeTruthy();
    expect(closes).toBe(1);
    expect(a.admin.signOut).not.toHaveBeenCalled();
    expect(screen.getByTestId("delete-account-password")).toBeTruthy();
  });
  it.each([["the same account", "me", true], ["a different account", "someone-else", false]] as const)(
    "review 29 Nov, email code: a code that signs in %s %s the account", async (_l, id, closesIt) => {
      a.verifyOtp.mockResolvedValue({ data: { user: { id } }, error: null });
      await toReauthStep();
      await fireEvent.changeText(await screen.findByTestId("delete-account-code"), "123456");
      await fireEvent.press(screen.getByTestId("delete-account-code-confirm"));
      if (closesIt) {
        await waitFor(() => expect(alert).toHaveBeenCalledWith(CLOSED_TITLE, CLOSED_TEXT));
        expect(closes).toBe(2);
      } else {
        expect(await screen.findByText(OTHER_ACCOUNT_RESTORED)).toBeTruthy();
        expect(closes).toBe(1);
        expect(a.setSession).toHaveBeenCalledWith({ access_token: "this-phone", refresh_token: "this-phone-refresh" });
        expect(a.admin.signOut).not.toHaveBeenCalled();
      }
    });
  it("review 29 Nov: a password for a different account closes nothing and keeps this account signed in", async () => {
    a.signInWithPassword.mockResolvedValue(signedIn("someone-else"));
    await toReauthStep();
    await fireEvent.press(screen.getByTestId("delete-account-use-password"));
    await fireEvent.changeText(await screen.findByTestId("delete-account-password"), "s3cret");
    await fireEvent.press(screen.getByTestId("delete-account-password-confirm"));
    expect(await screen.findByText(OTHER_ACCOUNT_RESTORED)).toBeTruthy();
    expect(closes).toBe(1);                                   // only the first, refused attempt
    expect(alert).not.toHaveBeenCalledWith(CLOSED_TITLE, CLOSED_TEXT);
    expect(a.admin.signOut).not.toHaveBeenCalled();
    expect(a.setSession).toHaveBeenCalledWith({ access_token: "this-phone", refresh_token: "this-phone-refresh" });
  });
  it("the database still decides: if it still finds no recent sign-in after the password, nothing is closed", async () => {
    rpc.mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? ok(null) : (closes += 1, err("reauth_required"))));
    a.signInWithPassword.mockResolvedValue(signedIn());
    await toReauthStep();
    await fireEvent.press(screen.getByTestId("delete-account-use-password"));
    await fireEvent.changeText(await screen.findByTestId("delete-account-password"), "s3cret");
    await fireEvent.press(screen.getByTestId("delete-account-password-confirm"));
    await waitFor(() => expect(closes).toBe(2));
    expect(alert).not.toHaveBeenCalledWith(CLOSED_TITLE, CLOSED_TEXT);
    expect(a.admin.signOut).not.toHaveBeenCalled();
    expect(screen.getByTestId("delete-account-password")).toBeTruthy();   // asked again, not closed
  });
  it("sending again works once email is back, and then the code path is the ordinary one", async () => {
    a.signInWithOtp.mockResolvedValueOnce({ error: { message: "rate limit", status: 429 } }).mockResolvedValue({ error: null });
    await toReauthStep();
    expect(screen.queryByTestId("delete-account-code")).toBeNull();
    await fireEvent.press(screen.getByTestId("delete-account-resend"));
    expect(await screen.findByTestId("delete-account-code")).toBeTruthy();
    expect(screen.queryByTestId("delete-account-reauth-unsent")).toBeNull();
  });

  it("a wrong password shows the fixed text and closes nothing", async () => {
    a.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { message: "Invalid login credentials", status: 400, code: "invalid_credentials" } });
    await toCodeStep();
    await fireEvent.press(screen.getByTestId("delete-account-use-password"));
    await fireEvent.changeText(await screen.findByTestId("delete-account-password"), "wrong");
    await fireEvent.press(screen.getByTestId("delete-account-password-confirm"));
    expect(await screen.findByText("That email and password don't match.")).toBeTruthy();
    expect(closes).toBe(1);
    expect(a.admin.signOut).not.toHaveBeenCalled();
  });
});

/**
 * WS9: the dedicated deletion code (lib/deletionCode.ts, components/DeletionCodeStep.tsx) against Main's contract
 * (dev/101-deletion-code 7ea0109c). Account binding, one attempt per tap, every answer, expiry countdown, resend wait,
 * duplicate taps, cancel, interrupted answers, the build switch and the existing flow when the routes are missing.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import {
  CODE_LIFETIME_S, DELETION_CODE_ROUTES, DELETION_CODE_TEXT as T, RESEND_AFTER_S, cleanCode, closeWithCode, deletionCodeOn, mmss, requestDeletionCode,
  type CodeDeps,
} from "../lib/deletionCode";
import { CLOSE_FAILED, CLOSE_MESSAGES, PROCESSING_PAUSED, REAUTH_UNREACHABLE } from "../lib/accountClosing";
import { DeletionCodeStep } from "../components/DeletionCodeStep";

type Ans = { status: number; body: unknown } | null;
const stored = { userId: "A", token: "tok-A" };
function deps(answers: Ans[] | ((path: string, body?: unknown) => Ans | Promise<Ans>)) {
  const q = Array.isArray(answers) ? [...answers] : null;
  const post = jest.fn(async (path: string, _token: string, body?: unknown) => (q ? q.shift() ?? null : await (answers as (p: string, b?: unknown) => Ans)(path, body)));
  const session = jest.fn(async () => (stored.userId ? { ...stored } : null));
  return { session, post } as CodeDeps & { post: jest.Mock; session: jest.Mock };
}
beforeEach(() => { stored.userId = "A"; stored.token = "tok-A"; });

describe("request", () => {
  it.each([
    [200, { sent: true }, { kind: "sent" }],
    [404, {}, { kind: "not_supported" }],
    [401, { reason: "no_session" }, { kind: "refused", message: T.signedOut }],
    [409, { reason: "already_closing" }, { kind: "refused", message: T.alreadyClosing }],
    [422, { reason: "no_email" }, { kind: "refused", message: T.noEmail }],
    [429, { reason: "too_many" }, { kind: "refused", message: T.tooMany, retry: true }],
    [502, { reason: "send_failed" }, { kind: "refused", message: T.sendFailed, retry: true }],
    [503, { reason: "unavailable" }, { kind: "refused", message: T.unavailable }],
    [500, {}, { kind: "refused", message: CLOSE_FAILED }],
  ])("%i → outcome", async (status, body, want) => {
    const d = deps([{ status, body }]);
    expect(await requestDeletionCode(d, "A")).toMatchObject(want);
    expect(d.post).toHaveBeenCalledTimes(1);
    expect(d.post).toHaveBeenCalledWith(DELETION_CODE_ROUTES.request, "tok-A");
  });
  it("no answer: the connection message, no retry", async () => {
    const d = deps([null]);
    expect(await requestDeletionCode(d, "A")).toMatchObject({ kind: "refused", message: REAUTH_UNREACHABLE, retry: true });
    expect(d.post).toHaveBeenCalledTimes(1);
  });
  it("another account is signed in: nothing is sent", async () => {
    stored.userId = "B";
    const d = deps([{ status: 200, body: {} }]);
    expect((await requestDeletionCode(d, "A")).kind).toBe("refused");
    expect(d.post).not.toHaveBeenCalled();
  });
  it("the step was left while the session was read: aborted, nothing sent", async () => {
    let alive = true;
    const d = deps([{ status: 200, body: {} }]);
    d.session.mockImplementationOnce(async () => { alive = false; return { ...stored }; });
    expect(await requestDeletionCode(d, "A", () => alive)).toEqual({ kind: "aborted" });
    expect(d.post).not.toHaveBeenCalled();
  });
});

describe("close with the code", () => {
  const C = (status: number, body: unknown) => deps([{ status, body }]);
  it("sends only the six digits, once, with the starting account's token", async () => {
    const d = C(200, { closed: true, appleRevoked: false, handovers: 1 });
    expect(await closeWithCode(d, "A", " 123-456 ")).toEqual({ kind: "closed", already: false, handovers: 1, appleRevoked: false });
    expect(d.post.mock.calls).toEqual([[DELETION_CODE_ROUTES.close, "tok-A", { code: "123456" }]]);
  });
  it("already closed (a repeat): closed", async () => {
    expect(await closeWithCode(C(200, { closed: true, already: true }), "A", "123456")).toMatchObject({ kind: "closed", already: true });
  });
  it.each([
    [{ reason: "code_wrong", left: 3 }, { kind: "wrong", left: 3, message: "That code isn't right. 3 tries left." }],
    [{ reason: "code_wrong", left: 1 }, { kind: "wrong", left: 1, message: T.wrongOne }],
    [{ reason: "code_wrong", left: 0 }, { kind: "need_new_code", message: T.locked }],
    [{ reason: "code_wrong" }, { kind: "wrong", left: null, message: T.wrongNoCount }],
    [{ reason: "code_expired" }, { kind: "need_new_code", message: T.expired }],
    [{ reason: "code_locked" }, { kind: "need_new_code", message: T.locked }],
    [{ reason: "code_used" }, { kind: "need_new_code", message: T.used }],
    [{ reason: "no_code" }, { kind: "need_new_code", message: T.noCode }],
    [{ reason: "bad_code" }, { kind: "wrong", message: T.badCode }],
    [{ reason: "something_new" }, { kind: "refused", message: CLOSE_FAILED }],
  ])("422 %j", async (body, want) => {
    expect(await closeWithCode(C(422, body), "A", "123456")).toMatchObject(want);
  });
  it.each([
    [409, { reason: "staff_role" }, { kind: "refused", message: CLOSE_MESSAGES.staff_role }],
    [409, { reason: "admin_role" }, { kind: "refused", message: CLOSE_MESSAGES.admin_role }],
    [409, { reason: "processing_unavailable" }, { kind: "refused", message: PROCESSING_PAUSED }],
    [401, {}, { kind: "refused", message: T.signedOut }],
    [503, {}, { kind: "refused", message: T.unavailable }],
    [500, {}, { kind: "unknown" }],
    [200, { closed: false }, { kind: "unknown" }],
  ])("%i %j", async (status, body, want) => {
    expect(await closeWithCode(C(status, body), "A", "123456")).toMatchObject(want);
  });
  it("no answer after sending: UNKNOWN (never 'not deleted'), not retried", async () => {
    const d = deps([null]);
    expect(await closeWithCode(d, "A", "123456")).toEqual({ kind: "unknown", message: T.unknown });
    expect(d.post).toHaveBeenCalledTimes(1);
  });
  it("fewer than six digits: nothing sent", async () => {
    const d = C(200, { closed: true });
    expect(await closeWithCode(d, "A", "12 34")).toMatchObject({ kind: "wrong", message: T.badCode });
    expect(d.post).not.toHaveBeenCalled();
  });
  it("another account signed in: nothing sent", async () => {
    stored.userId = "B";
    const d = C(200, { closed: true });
    expect((await closeWithCode(d, "A", "123456")).kind).toBe("refused");
    expect(d.post).not.toHaveBeenCalled();
  });
  it("a reason that is not a plain word is ignored (no injected text shown)", async () => {
    expect(await closeWithCode(C(422, { reason: "<b>pay here</b>" }), "A", "123456")).toMatchObject({ kind: "refused", message: CLOSE_FAILED });
  });
});

describe("helpers and switch", () => {
  it("cleanCode, mmss", () => {
    expect(cleanCode("1 2-3 4 5 6 7")).toBe("123456");
    expect(mmss(600)).toBe("10:00"); expect(mmss(59)).toBe("0:59"); expect(mmss(-3)).toBe("0:00");
  });
  it("on only with exactly '1'", () => {
    expect(deletionCodeOn("1")).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes"]) expect(deletionCodeOn(v)).toBe(false);
  });
});

describe("the step on screen", () => {
  let t = 1_000_000;
  const now = () => t;
  beforeEach(() => { jest.useFakeTimers(); t = 1_000_000; });
  afterEach(() => { jest.useRealTimers(); });
  const advance = async (s: number) => { t += s * 1000; await act(async () => { jest.advanceTimersByTime(s * 1000); }); };
  const mount = (d: CodeDeps, onOutcome = jest.fn(), onCancel = jest.fn()) =>
    render(<DeletionCodeStep userId="A" email="rana@example.test" deps={d} onOutcome={onOutcome} onCancel={onCancel} now={now} />).then(() => ({ onOutcome, onCancel }));
  const type = async (v: string) => { await fireEvent.changeText(screen.getByTestId("deletion-code-input"), v); };

  it("shows where the code went, the warning, and a countdown that ends in 'expired' (confirm disabled)", async () => {
    await mount(deps([]));
    expect(screen.getByTestId("deletion-code-sent").props.children).toContain("rana@example.test");
    expect(screen.getByText(T.warningTitle)).toBeTruthy();
    expect(screen.getByTestId("deletion-code-expiry").props.children).toBe("The code expires in 10:00.");
    await advance(61);
    expect(screen.getByTestId("deletion-code-expiry").props.children).toBe("The code expires in 8:59.");
    await advance(CODE_LIFETIME_S);
    expect(screen.getByTestId("deletion-code-expiry").props.children).toBe(T.expired);
    await type("123456");
    expect(screen.getByTestId("deletion-code-confirm").props.accessibilityState.disabled).toBe(true);
  });
  it("confirm stays off until six digits; a pasted code with spaces works", async () => {
    await mount(deps([]));
    await type("12 3");
    expect(screen.getByTestId("deletion-code-confirm").props.accessibilityState.disabled).toBe(true);
    await type("123 456");
    expect(screen.getByTestId("deletion-code-input").props.value).toBe("123456");
    expect(screen.getByTestId("deletion-code-confirm").props.accessibilityState.disabled).toBe(false);
  });
  it("wrong code: the tries left, the field cleared, the step stays; the parent is not told", async () => {
    const d = deps([{ status: 422, body: { reason: "code_wrong", left: 2 } }]);
    const { onOutcome } = await mount(d);
    await type("111111");
    await fireEvent.press(screen.getByTestId("deletion-code-confirm"));
    expect(screen.getByTestId("deletion-code-problem").props.children).toBe("That code isn't right. 2 tries left.");
    expect(screen.getByTestId("deletion-code-input").props.value).toBe("");
    expect(onOutcome).not.toHaveBeenCalled();
  });
  it("locked: only a new code helps (confirm off until a new code is sent)", async () => {
    const d = deps([{ status: 422, body: { reason: "code_locked" } }, { status: 200, body: { sent: true } }]);
    await mount(d);
    await type("111111");
    await fireEvent.press(screen.getByTestId("deletion-code-confirm"));
    expect(screen.getByTestId("deletion-code-problem").props.children).toBe(T.locked);
    await type("222222");
    expect(screen.getByTestId("deletion-code-confirm").props.accessibilityState.disabled).toBe(true);
    await advance(RESEND_AFTER_S);
    await fireEvent.press(screen.getByTestId("deletion-code-resend"));
    expect(screen.getByTestId("deletion-code-info").props.children).toBe(T.resent);
    await type("333333");
    expect(screen.getByTestId("deletion-code-confirm").props.accessibilityState.disabled).toBe(false);
  });
  it("resend is offered only after RESEND_AFTER_S, then restarts the countdown", async () => {
    const d = deps([{ status: 200, body: { sent: true } }]);
    await mount(d);
    expect(screen.getByTestId("deletion-code-resend").props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId("deletion-code-resend-wait").props.children).toBe("You can ask for a new code in 1:00.");
    await advance(RESEND_AFTER_S);
    await fireEvent.press(screen.getByTestId("deletion-code-resend"));
    expect(d.post).toHaveBeenCalledWith(DELETION_CODE_ROUTES.request, "tok-A");
    expect(screen.getByTestId("deletion-code-expiry").props.children).toBe("The code expires in 10:00.");
  });
  it("resend refused (too many): said, nothing else changes", async () => {
    await mount(deps([{ status: 429, body: { reason: "too_many" } }]));
    await advance(RESEND_AFTER_S);
    await fireEvent.press(screen.getByTestId("deletion-code-resend"));
    expect(screen.getByTestId("deletion-code-problem").props.children).toBe(T.tooMany);
  });
  it("duplicate taps: one close request (both taps before the answer)", async () => {
    let release!: (a: Ans) => void;
    const d = deps(() => new Promise<Ans>((r) => { release = r; }));
    const { onOutcome } = await mount(d);
    await type("123456");
    const host = screen.getByTestId("deletion-code-confirm").props as Record<string, unknown>;
    const onPress = (host.onPress ?? host.onClick) as () => unknown;
    if (typeof onPress !== "function") throw new Error("keys: " + Object.keys(host).join(","));
    await act(async () => {
      const taps = [onPress(), onPress(), onPress()];
      for (let i = 0; i < 50 && !release; i++) await Promise.resolve();
      release({ status: 200, body: { closed: true } });
      await Promise.all(taps);
    });
    expect(d.post).toHaveBeenCalledTimes(1);
    expect(onOutcome).toHaveBeenCalledTimes(1);
  });
  it.each([[{ status: 200, body: { closed: true } }, "closed"], [{ status: 409, body: { reason: "admin_role" } }, "refused"], [null, "unknown"]] as const)("%j reaches the parent as %s", async (ans, kind) => {
    const d = deps([ans]);
    const { onOutcome } = await mount(d);
    await type("123456");
    await fireEvent.press(screen.getByTestId("deletion-code-confirm"));
    expect(onOutcome).toHaveBeenCalledWith(expect.objectContaining({ kind }));
  });
  it("cancel closes without any request", async () => {
    const d = deps([]);
    const { onCancel } = await mount(d);
    await fireEvent.press(screen.getByTestId("deletion-code-cancel"));
    expect(onCancel).toHaveBeenCalled();
    expect(d.post).not.toHaveBeenCalled();
  });
});

describe("server timings (Main #517 8026545771: expires_at, retry_after_s), with sane bounds", () => {
  const { timing } = jest.requireActual("../lib/deletionCode") as typeof import("../lib/deletionCode");
  const now = Date.parse("2026-12-24T10:00:00Z");
  it("used when present and sane; otherwise null (the app's 10 min / 60 s)", () => {
    expect(timing({ expires_at: "2026-12-24T10:10:00Z", retry_after_s: 60 }, now)).toEqual({ expiresAt: Date.parse("2026-12-24T10:10:00Z"), retryAfterS: 60 });
    expect(timing({}, now)).toEqual({ expiresAt: null, retryAfterS: null });
    // Main's route today (bb8b2a62): {sent: true, expires_in_s: 600}
    expect(timing({ sent: true, expires_in_s: 600 }, now)).toEqual({ expiresAt: now + 600_000, retryAfterS: null });
    expect(timing({ expires_in_s: 30 }, now).expiresAt).toBeNull();      // under a minute
    expect(timing({ expires_in_s: 86400 }, now).expiresAt).toBeNull();   // a day
    expect(timing({ expires_in_s: "600" }, now).expiresAt).toBeNull();   // not a number
    expect(timing({ expires_at: "2026-12-24T10:00:30Z" }, now).expiresAt).toBeNull();   // under a minute: a wrong clock
    expect(timing({ expires_at: "2026-12-25T10:00:00Z" }, now).expiresAt).toBeNull();   // a day ahead
    expect(timing({ expires_at: "soon", retry_after_s: -5 }, now)).toEqual({ expiresAt: null, retryAfterS: null });
    expect(timing({ retry_after_s: 99999 }, now).retryAfterS).toBeNull();
    expect(timing({ retry_after_s: 12.2 }, now).retryAfterS).toBe(13);
  });
  it("request: a sent answer carries the timings; 429 with a wait says when", async () => {
    const d = { ...deps([{ status: 200, body: { sent: true, expires_at: "2026-12-24T10:10:00Z", retry_after_s: 90 } }]), now: () => now };
    expect(await requestDeletionCode(d, "A")).toEqual({ kind: "sent", expiresAt: Date.parse("2026-12-24T10:10:00Z"), retryAfterS: 90 });
    const r = await requestDeletionCode(deps([{ status: 429, body: { reason: "too_many", retry_after_s: 1200 } }]), "A");
    expect(r).toMatchObject({ kind: "refused", message: "Too many codes were asked for. You can ask for a new one in 20:00." });
  });
});

describe("the step with server timings, accessibility and Arabic", () => {
  let t = 1_000_000;
  beforeEach(() => { jest.useFakeTimers(); t = 1_000_000; });
  afterEach(() => { jest.useRealTimers(); });
  it("the countdown and the resend wait follow the server's values", async () => {
    await render(<DeletionCodeStep userId="A" email={null} deps={deps([])} onOutcome={jest.fn()} onCancel={jest.fn()} now={() => t} expiresAt={t + 5 * 60_000} retryAfterS={90} />);
    expect(screen.getByTestId("deletion-code-expiry").props.children).toBe("The code expires in 5:00.");
    expect(screen.getByTestId("deletion-code-resend-wait").props.children).toBe("You can ask for a new code in 1:30.");
    expect(screen.getByTestId("deletion-code-sent").props.children).toBe(T.sentToYou);
  });
  it("screen readers: the countdown is a polite live region, problems are alerts, the warning is one readable block", async () => {
    await render(<DeletionCodeStep userId="A" email="x@example.test" deps={deps([{ status: 422, body: { reason: "code_wrong", left: 2 } }])} onOutcome={jest.fn()} onCancel={jest.fn()} now={() => t} />);
    expect(screen.getByTestId("deletion-code-expiry").props.accessibilityLiveRegion).toBe("polite");
    expect(screen.getByTestId("deletion-code-warning").props.accessible).toBe(true);
    expect(screen.getByTestId("deletion-code-input").props.accessibilityLabel).toBe(T.label);
    await fireEvent.changeText(screen.getByTestId("deletion-code-input"), "111111");
    await fireEvent.press(screen.getByTestId("deletion-code-confirm"));
    expect(screen.getByTestId("deletion-code-problem").props.accessibilityRole).toBe("alert");
  });
  it("every message has Arabic with no English left (MatchSlot and the e-mail subject excepted)", () => {
    const AR = jest.requireActual("../lib/i18n/ar.json") as Record<string, string>;
    for (const [k, en] of Object.entries(T)) {
      const key = en.replace(/MatchSlot account deletion/, "MatchSlot account deletion");
      const ar = AR[key] ?? AR[en.replace(/MatchSlot/g, "{0}")];
      expect([k, typeof ar]).toEqual([k, "string"]);
      expect(ar.replace(/«[^»]*»/g, "").replace(/\{0\}/g, "")).not.toMatch(/[A-Za-z]{3,}/);
    }
  });
});

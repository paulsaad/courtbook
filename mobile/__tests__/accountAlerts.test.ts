// 17 Dec (Paul): lock-screen alerts for club application submissions and decisions, generic text, authenticated
// destinations. The push tap and the Bell row lead to the same places; nothing of another account is shown.
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { noticeTarget } from "../lib/activity";
import { parsePush, pushTarget, APPLICATION_DECISION_KIND, APPLICATION_SUBMITTED_KIND } from "../lib/push/payload";

const ME = "u-me", OTHER = "u-other";
const APP = "33333333-3333-4333-8333-333333333333", CLUB = "44444444-4444-4444-8444-444444444444";
const n = (o: Record<string, unknown> = {}) => ({ v: 1, t: "n", id: "n1", r: 1, k: APPLICATION_DECISION_KIND, b: null, m: null, p: ME, g: 3, ...o });
const SITE = "https://staging.matchslot.app";

describe("payload: the application and club ids", () => {
  it("read when present, null when absent; Android strings accepted", () => {
    expect(parsePush(n({ a: APP, c: CLUB }))).toMatchObject({ a: APP, c: CLUB });
    expect(parsePush(n())).toMatchObject({ a: null, c: null });
  });
  it("a non-string id makes the whole notice invalid (opens nothing)", () => {
    for (const bad of [{ a: 5 }, { c: {} }, { a: [] }, { a: "x".repeat(65) }]) expect(parsePush(n(bad))).toBeNull();
  });
});

describe("push tap: a decision on my club application", () => {
  it("approved, with its club: that club's workspace", () => {
    expect(pushTarget(parsePush(n({ a: APP, c: CLUB })), ME)).toEqual({ pathname: "/desk", params: { club: CLUB } });
  });
  it("changes requested or rejected (no club): that application, read again from the server", () => {
    expect(pushTarget(parsePush(n({ a: APP })), ME)).toEqual({ pathname: "/club-applications/[id]", params: { id: APP, from: "notice" } });
  });
  it("no usable id (malformed or a row from before 0154): the applications list, never a crafted route", () => {
    expect(pushTarget(parsePush(n()), ME)).toEqual({ pathname: "/club-applications" });
    expect(pushTarget(parsePush(n({ a: "../admin", c: "not-a-uuid" })), ME)).toEqual({ pathname: "/club-applications" });
  });
  it("another account's alert, or nobody signed in: Home, showing nothing of it", () => {
    expect(pushTarget(parsePush(n({ a: APP, c: CLUB, p: OTHER })), ME)).toEqual({ pathname: "/" });
    expect(pushTarget(parsePush(n({ a: APP })), null)).toEqual({ pathname: "/" });
  });
  it("the Bell row of the same notice opens the same place", () => {
    expect(noticeTarget({ kind: APPLICATION_DECISION_KIND, match_id: null, application_id: APP, club_id: CLUB })).toMatchObject({ pathname: "/desk", params: { club: CLUB } });
    expect(noticeTarget({ kind: APPLICATION_DECISION_KIND, match_id: null, application_id: APP })).toMatchObject({ pathname: "/club-applications/[id]", params: { id: APP } });
  });
});

describe("a new club application, for MatchSlot's administrators", () => {
  const sub = (o: Record<string, unknown> = {}) => n({ k: APPLICATION_SUBMITTED_KIND, a: APP, ...o });
  it("the push tap opens the Bell (in the app, signed in)", () => {
    expect(pushTarget(parsePush(sub()), ME)).toEqual({ pathname: "/activity" });
  });
  it("another account's alert: Home", () => {
    expect(pushTarget(parsePush(sub({ p: OTHER })), ME)).toEqual({ pathname: "/" });
  });
  it("the Bell row links to the review page on this app's own website (administrators sign in there)", () => {
    expect(noticeTarget({ kind: APPLICATION_SUBMITTED_KIND, match_id: null, application_id: APP }, SITE))
      .toEqual({ pathname: "external", url: `${SITE}/admin/applications/${APP}`, params: {}, hint: "Opens the review on the website" });
  });
  it("without the app's website, or without a valid id: not a link", () => {
    expect(noticeTarget({ kind: APPLICATION_SUBMITTED_KIND, match_id: null, application_id: APP }, null)).toBeNull();
    expect(noticeTarget({ kind: APPLICATION_SUBMITTED_KIND, match_id: null, application_id: "x/../../evil" }, SITE)).toBeNull();
    expect(noticeTarget({ kind: APPLICATION_SUBMITTED_KIND, match_id: null }, SITE)).toBeNull();
  });
});

describe("Android channel", () => {
  it("an Account channel exists for these alerts (created in JavaScript: no native change)", () => {
    jest.isolateModules(() => {
      jest.doMock("expo-router", () => ({ router: { push: jest.fn() } }));
      // the channel list is a plain constant; read it from the source to avoid starting the push root
      const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../lib/push/PushRoot.tsx"), "utf8") as string;
      expect(src).toMatch(/\{ id: "account", name: "Account"/);
    });
  });
});

describe("18 Dec: administrator-only notices open their website page", () => {
  const SITE2 = "https://staging.matchslot.app";
  it.each([["coach_reported", "/admin/reports"], ["photo_reported", "/admin/reports"], ["notice_delivery_failed", "/admin/notices"]])("%s → %s", (kind, page) => {
    expect(noticeTarget({ kind, match_id: null }, SITE2)).toMatchObject({ pathname: "external", url: `${SITE2}${page}` });
    expect(noticeTarget({ kind, match_id: null }, null)).toBeNull();
    expect(pushTarget(parsePush(n({ k: kind })), ME)).toEqual({ pathname: "/activity" });
    expect(pushTarget(parsePush(n({ k: kind, p: OTHER })), ME)).toEqual({ pathname: "/" });
  });
  it("an unknown kind never opens unrelated content: the Bell for a push, no link in the Bell", () => {
    expect(pushTarget(parsePush(n({ k: "something_new" })), ME)).toEqual({ pathname: "/activity" });
    expect(noticeTarget({ kind: "something_new", match_id: null }, SITE2)).toBeNull();
  });
});

describe("s11 (0157): photo decisions are pushed in the account category", () => {
  it("open Profile from a push, as the Bell row does; another account's opens Home", () => {
    for (const k of ["photo_approved", "photo_declined"]) {
      expect(pushTarget(parsePush(n({ k })), ME)).toEqual({ pathname: "/profile" });
      expect(noticeTarget({ kind: k, match_id: null })).toMatchObject({ pathname: "/profile" });
      expect(pushTarget(parsePush(n({ k, p: OTHER })), ME)).toEqual({ pathname: "/" });
    }
  });
});

describe("s12 (0159): coaching notices", () => {
  const L = "55555555-5555-4555-8555-555555555555";
  it("a lesson for a participant opens My lessons; for the coach, that lesson (or the workspace without an id)", () => {
    for (const k of ["lesson_update", "lesson_cancelled"]) {
      expect(pushTarget(parsePush(n({ k, l: L })), ME)).toEqual({ pathname: "/my-lessons" });
      expect(noticeTarget({ kind: k, match_id: null, lesson_id: L })).toMatchObject({ pathname: "/my-lessons" });
    }
    for (const k of ["lesson_left", "lesson_booking_unlinked"]) {
      expect(pushTarget(parsePush(n({ k, l: L })), ME)).toEqual({ pathname: "/coach-lesson/[id]", params: { id: L } });
      expect(pushTarget(parsePush(n({ k, l: "not-a-uuid" })), ME)).toEqual({ pathname: "/coach-ws/today" });
      expect(noticeTarget({ kind: k, match_id: null, lesson_id: L })).toMatchObject({ pathname: "/coach-lesson/[id]", params: { id: L } });
    }
  });
  it("a coach application: the applicant's decision opens the application; a new one, for administrators, the website", () => {
    expect(pushTarget(parsePush(n({ k: "coach_application", ca: APP })), ME)).toEqual({ pathname: "/register-coach" });
    expect(pushTarget(parsePush(n({ k: "coach_application_submitted", ca: APP })), ME)).toEqual({ pathname: "/activity" });
    expect(noticeTarget({ kind: "coach_application_submitted", match_id: null }, SITE)).toMatchObject({ pathname: "external", url: `${SITE}/admin/coach-applications` });
    expect(noticeTarget({ kind: "coach_application_submitted", match_id: null })).toBeNull();
  });
  it("another account's lesson alert opens Home; a non-string lesson id makes the notice invalid", () => {
    expect(pushTarget(parsePush(n({ k: "lesson_update", l: L, p: OTHER })), ME)).toEqual({ pathname: "/" });
    expect(parsePush(n({ l: 5 }))).toBeNull();
    expect(parsePush(n({ ca: {} }))).toBeNull();
  });
});

/** Player-initiated lesson requests (isolated development, COACH-BOOKING-PLAN.md): the app side of the proposed contract. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import { decideRequest, readRequests, requestLesson, requestProblem, requestRefusal, freeStarts, startsByDay, readFreeTimes, withdrawRequest, REQUEST_WORDS, NOTE_MAX } from "../lib/coach/requests";

const db = (answer: { data?: unknown; error?: unknown }) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return { calls, rpc: (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null }); } };
};
const row = (o: Record<string, unknown> = {}) => ({ id: "r1", role: "player", coach_id: "c1", coach_name: "Rami", player_name: "Maya", sport: "padel", minutes: 60,
  price_usd: "25.00", starts_at: "2027-01-05T15:00:00Z", place: "North Coast Padel (test)", note: null, status: "pending", decline_reason: null,
  lesson_id: null, rev: 1, expires_at: "2027-01-03T15:00:00Z", ...o });

describe("reading requests", () => {
  it("not deployed yet (PGRST202): the feature is hidden, nothing thrown", async () => {
    expect(await readRequests(db({ error: { code: "PGRST202", message: "Could not find the function" } }))).toEqual({ available: false });
  });
  it("splits my requests (player) from requests to me (coach), sorted by time, prices in cents", async () => {
    const r = await readRequests(db({ data: [row({ id: "b", starts_at: "2027-01-06T10:00:00Z" }), row({ id: "a" }), row({ id: "c", role: "coach" })] }));
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.mine.map((x) => x.id)).toEqual(["a", "b"]);
    expect(r.toMe.map((x) => x.id)).toEqual(["c"]);
    expect(r.mine[0].price_cents).toBe(2500);
  });
  it("an unexpected answer is refused, never guessed", async () => {
    await expect(readRequests(db({ data: [row({ status: "maybe" })] }))).rejects.toThrow();
    await expect(readRequests(db({ data: [row({ role: "admin" })] }))).rejects.toThrow();
  });
  it("another error is told in words", async () => {
    await expect(readRequests(db({ error: { message: "account_suspended" } }))).rejects.toThrow(REQUEST_WORDS.account_suspended);
  });
});

describe("writing", () => {
  const input = { coachId: "c1", offeringId: "o1", start: new Date("2027-01-05T15:00:00Z"), placeClubId: "k1", note: "  First lesson  ", token: "t-1" };
  it("request_lesson sends literal names, the trimmed note and the attempt token", async () => {
    const d = db({ data: "r9" });
    expect(await requestLesson(input, d)).toEqual({ ok: true, value: "r9" });
    expect(d.calls).toEqual([{ fn: "request_lesson", args: { p_coach: "c1", p_offering: "o1", p_start: "2027-01-05T15:00:00.000Z", p_place_club: "k1", p_note: "First lesson", p_token: "t-1" } }]);
  });
  it("an empty note is sent as null", async () => {
    const d = db({ data: "r9" });
    await requestLesson({ ...input, note: "   " }, d);
    expect(d.calls[0].args.p_note).toBeNull();
  });
  it("refusals come back in words: the time was taken, limits, blocked", async () => {
    expect(await requestLesson(input, db({ error: { message: "coach_time_taken" } }))).toEqual({ ok: false, code: "coach_time_taken", text: REQUEST_WORDS.coach_time_taken });
    expect((await requestLesson(input, db({ error: { message: "request_limit" } }))).ok).toBe(false);
    expect(requestRefusal({ message: "request_expired" }).code).toBe("request_expired");
    expect(requestRefusal({ message: "lesson_overlap" }).text).toMatch(/^You already have a lesson at that time/);   // the coach's side
    expect(requestRefusal({ message: "request_limit_coach" }).code).toBe("request_limit_coach");   // longest code wins over request_limit
    expect(requestRefusal(new Error("Network request failed")).code).toBe("network");
  });
  it("accept returns the lesson; decline sends the reason and no lesson; both carry the revision", async () => {
    const a = db({ data: "L1" });
    expect(await decideRequest({ id: "r1", rev: 3 }, true, "ignored", a)).toEqual({ ok: true, value: "L1" });
    expect(a.calls[0]).toEqual({ fn: "decide_lesson_request", args: { p_request: "r1", p_accept: true, p_reason: null, p_rev: 3 } });
    const d = db({ data: null });
    expect(await decideRequest({ id: "r1", rev: 3 }, false, "Fully booked", d)).toEqual({ ok: true, value: null });
    expect(d.calls[0].args).toEqual({ p_request: "r1", p_accept: false, p_reason: "Fully booked", p_rev: 3 });
    expect(await decideRequest({ id: "r1", rev: 3 }, true, null, db({ error: { message: "stale_request" } }))).toMatchObject({ ok: false, code: "stale_request" });
  });
  it("withdraw", async () => {
    const d = db({});
    expect(await withdrawRequest("r1", d)).toEqual({ ok: true, value: null });
    expect(d.calls[0]).toEqual({ fn: "withdraw_lesson_request", args: { p_request: "r1" } });
  });
  it("checked on the phone first: a time in the past or a long note sends nothing", () => {
    const now = Date.parse("2027-01-05T16:00:00Z");
    expect(requestProblem(input, now)).toBe(REQUEST_WORDS.request_in_past);
    expect(requestProblem({ ...input, note: "x".repeat(NOTE_MAX + 1) }, Date.parse("2027-01-01T00:00:00Z"))).toBe(REQUEST_WORDS.bad_note);
    expect(requestProblem(input, Date.parse("2027-01-01T00:00:00Z"))).toBeNull();
  });
});

describe("start options inside the coach's free windows (club time)", () => {
  const tz = "Asia/Beirut";
  const early = Date.parse("2027-01-01T00:00:00Z");
  const P = (a: string, b: string) => ({ starts_at: a, ends_at: b });
  const hm = (ds: Date[]) => startsByDay(ds, tz).flatMap((g) => g.times.map((t) => `${g.day} ${t.label}`));
  // 17:00–19:00 Beirut on 5 Jan 2027 = 15:00–17:00 UTC
  it("CR-2: every 30 minutes from a free period's start while the lesson ends inside it", () => {
    expect(hm(freeStarts([P("2027-01-05T15:00:00Z", "2027-01-05T17:00:00Z")], 60, early))).toEqual(["2027-01-05 17:00", "2027-01-05 17:30", "2027-01-05 18:00"]);
    expect(hm(freeStarts([P("2027-01-05T15:00:00Z", "2027-01-05T17:00:00Z")], 90, early))).toEqual(["2027-01-05 17:00", "2027-01-05 17:30"]);
  });
  it("a booked lesson already removed by the server splits the period: only the free parts are offered; a period ending :45 starts on :00/:30", () => {
    // free 17:00–18:00 and 19:00–20:45 (the server took out a lesson 18:00–19:00)
    expect(hm(freeStarts([P("2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z"), P("2027-01-05T17:00:00Z", "2027-01-05T18:45:00Z")], 60, early)))
      .toEqual(["2027-01-05 17:00", "2027-01-05 19:00", "2027-01-05 19:30"]);
    // a period starting 17:15 (after a 45-minute lesson) offers 17:30 first
    expect(hm(freeStarts([P("2027-01-05T15:15:00Z", "2027-01-05T17:00:00Z")], 60, early))).toEqual(["2027-01-05 17:30", "2027-01-05 18:00"]);
  });
  it("several periods and days, no duplicates, in order; grouped by the club's local day", () => {
    const g = startsByDay(freeStarts([P("2027-01-06T07:00:00Z", "2027-01-06T08:00:00Z"), P("2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z"), P("2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z")], 60, early), tz);
    expect(g.map((d) => [d.day, d.times.map((t) => t.label)])).toEqual([["2027-01-05", ["17:00"]], ["2027-01-06", ["09:00"]]]);
    // 23:30 Beirut belongs to that local day, not the UTC one
    expect(startsByDay([new Date("2027-01-05T21:30:00Z")], tz)[0].day).toBe("2027-01-05");
    expect(freeStarts([P("2027-01-05T15:00:00Z", "2027-01-05T15:45:00Z")], 60, early)).toEqual([]);
  });
  it("never inside the server's window edges: more than 30 minutes ahead, at most 28 days", () => {
    const per = [P("2027-01-05T15:00:00Z", "2027-01-05T17:00:00Z")];
    expect(hm(freeStarts(per, 60, Date.parse("2027-01-05T15:10:00Z")))).toEqual(["2027-01-05 18:00"]);
    expect(hm(freeStarts(per, 60, Date.parse("2027-01-05T14:59:00Z")))).toEqual(["2027-01-05 17:30", "2027-01-05 18:00"]);
    expect(hm(freeStarts([P("2027-02-02T15:00:00Z", "2027-02-02T17:00:00Z")], 60, Date.parse("2027-01-05T15:00:00Z")))).toEqual(["2027-02-02 17:00"]);
  });
  it("malformed rows are ignored; readFreeTimes asks for the club and 7 days, and reports a server without the function", async () => {
    expect(freeStarts([P("x", "y")], 60, early)).toEqual([]);
    const ok = db({ data: [P("2027-01-05T15:00:00Z", "2027-01-05T17:00:00Z"), { starts_at: 1 }], error: null });
    expect(await readFreeTimes("k1", "c1", "2027-01-05", ok)).toEqual({ available: true, free: [P("2027-01-05T15:00:00Z", "2027-01-05T17:00:00Z")] });
    expect(ok.calls).toEqual([{ fn: "coach_free_times", args: { p_coach: "k1", p_club: "c1", p_from: "2027-01-05", p_days: 7 } }]);
    expect(await readFreeTimes("k1", null, "2027-01-05", db({ data: null, error: { code: "PGRST202" } }))).toEqual({ available: false });
  });
});

describe("Paul's provisional rules (20 Dec)", () => {
  const { requestExpiry, effectiveStatus, pendingCount, MAX_PENDING, requestProblem, REQUEST_WORDS: W } = jest.requireActual("../lib/coach/requests");
  const sent = new Date("2026-12-20T10:00:00Z");
  it("expiry: 24 h after sending, or the start if earlier", () => {
    expect(requestExpiry(sent, new Date("2026-12-23T10:00:00Z")).toISOString()).toBe("2026-12-21T10:00:00.000Z");
    expect(requestExpiry(sent, new Date("2026-12-20T18:00:00Z")).toISOString()).toBe("2026-12-20T18:00:00.000Z");
    expect(requestExpiry(sent, new Date("2026-12-21T10:00:00Z")).toISOString()).toBe("2026-12-21T10:00:00.000Z");   // equal: same moment
  });
  it("a pending request past its expiry shows as expired, whatever the server has written yet; answered ones keep their status", () => {
    const at = Date.parse("2026-12-21T10:00:00Z");
    expect(effectiveStatus({ status: "pending", expires_at: "2026-12-21T10:00:00Z" }, at)).toBe("expired");
    expect(effectiveStatus({ status: "pending", expires_at: "2026-12-21T10:00:01Z" }, at)).toBe("pending");
    expect(effectiveStatus({ status: "accepted", expires_at: "2026-12-20T00:00:00Z" }, at)).toBe("accepted");
  });
  it("at most 3 waiting across all coaches: the 4th is refused before sending; expired ones don't count", () => {
    const at = Date.parse("2026-12-20T12:00:00Z");
    const live = { status: "pending", expires_at: "2026-12-21T09:00:00Z" }, dead = { status: "pending", expires_at: "2026-12-20T11:00:00Z" };
    expect(MAX_PENDING).toBe(3);
    expect(pendingCount([live, live, dead, { ...live, status: "declined" }], at)).toBe(2);
    const r = { coachId: "c", offeringId: "o", start: new Date("2026-12-22T15:00:00Z"), placeClubId: null, note: "", token: "t" };
    expect(requestProblem(r, at, 2)).toBeNull();
    expect(requestProblem(r, at, 3)).toBe(W.request_limit);
  });
  it("one waiting request per player-coach pair: a second one to the same coach is refused before sending", () => {
    const at = Date.parse("2026-12-20T12:00:00Z");
    const mk = (coach_id: string, expires_at = "2026-12-21T09:00:00Z") => ({ status: "pending", expires_at, coach_id });
    expect(pendingCount([mk("k1"), mk("k2"), mk("k1", "2026-12-20T11:00:00Z")], at, "k1")).toBe(1);
    expect(pendingCount([mk("k2")], at, "k1")).toBe(0);
    const r = { coachId: "k1", offeringId: "o", start: new Date("2026-12-22T15:00:00Z"), placeClubId: null, note: "", token: "t" };
    expect(requestProblem(r, at, 1, 1)).toBe(W.request_limit_coach);
    expect(requestProblem(r, at, 1, 0)).toBeNull();
  });
});

it("every refusal code in the server contract v2 (COACH-BOOKING-PLAN §8) has its own words", () => {
  const { REQUEST_WORDS: W } = jest.requireActual("../lib/coach/requests");
  for (const c of ["coach_not_listed", "own_coach", "group_not_requestable", "request_in_past", "coach_time_taken", "request_limit", "request_duplicate",
    "bad_note", "blocked", "age_not_confirmed", "rules_not_accepted", "account_suspended", "slow_down", "not_found", "request_not_pending",
    "request_expired", "not_a_coach", "stale_request", "lesson_overlap", "request_limit_coach", "availability_changed", "forbidden"]) expect([c, typeof W[c] === "string" && W[c] !== W.unknown]).toEqual([c, true]);
});

it("lesson request notices: the coach's open Today (Requests), the player's open My lessons; Bell and push agree; another account's push opens Home", () => {
  const { noticeTarget } = jest.requireActual("../lib/activity");
  const { parsePush, pushTarget } = jest.requireActual("../lib/push/payload");
  const ME = "11111111-1111-4111-8111-111111111111";
  const push = (k: string, p = ME) => ({ v: 1, t: "n", id: "n1", r: 1, k, b: null, m: null, p, g: 3 });
  expect(noticeTarget({ kind: "lesson_request", match_id: null })).toMatchObject({ pathname: "/coach-ws/today" });
  expect(noticeTarget({ kind: "lesson_request_update", match_id: null })).toMatchObject({ pathname: "/my-lessons" });
  expect(pushTarget(parsePush(push("lesson_request")), ME)).toEqual({ pathname: "/coach-ws/today" });
  expect(pushTarget(parsePush(push("lesson_request_update")), ME)).toEqual({ pathname: "/my-lessons" });
  expect(pushTarget(parsePush(push("lesson_request", "22222222-2222-4222-8222-222222222222")), ME)).toEqual({ pathname: "/" });
});

describe("CR-3 words (Paul, 21 Dec)", () => {
  const { refusal } = jest.requireActual("../lib/coach/contract");
  const { requestRefusal: rr } = jest.requireActual("../lib/coach/requests");
  it("coach-made lessons: client_time_taken has the coach's words; linking: link_time_taken has the player's words", () => {
    expect(refusal({ message: "client_time_taken" })).toEqual({ code: "client_time_taken", text: expect.stringMatching(/^This player already has a lesson with another coach at that time/) });
    expect(refusal({ message: "link_time_taken" }).text).toMatch(/^You can't link to this coach yet/);
  });
  it("a deadlock (one of two simultaneous changes failed whole) is a friendly retry, on both paths", () => {
    expect(refusal({ code: "40P01", message: "deadlock detected" }).code).toBe("try_again");
    expect(refusal({ message: "deadlock detected" }).text).toMatch(/nothing was saved\. Try again\.$/);
    expect(rr({ code: "40P01", message: "deadlock detected" }).code).toBe("try_again");
  });
});

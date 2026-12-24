import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  decideRequest, effectiveStatus, MAX_AHEAD_MS, MIN_LEAD_MS, notDeployed, pendingCount, readRequests, REQUEST_WORDS, requestLesson, requestProblem,
  requestRefusal, startTimes, withdrawRequest, type RpcClient,
} from "./lessonRequests";
import { noticeHref } from "@/app/notifications/ActivityList";

const NOW = Date.parse("2027-01-10T08:00:00Z");   // 10:00 in Beirut
const iso = (ms: number) => new Date(ms).toISOString();
const H = 3_600_000;

describe("lesson requests (0163, development): words", () => {
  it("every server refusal code has words, and the longest code wins (request_limit_coach is not request_limit)", () => {
    for (const code of ["request_limit_coach", "request_limit", "availability_changed", "lesson_overlap", "request_expired", "slow_down", "not_a_coach", "coach_time_taken",
      "request_duplicate", "request_not_pending", "stale_request", "group_not_requestable", "request_in_past", "own_coach", "coach_not_listed", "blocked", "place_unavailable"]) {
      const r = requestRefusal({ message: code });
      expect(r.code).toBe(code);
      expect(r.text).not.toMatch(/didn't work/);
    }
    expect(requestRefusal({ message: "request_limit_coach" }).text).toContain("with this coach");
    expect(requestRefusal({ message: "request_limit" }).text).toContain("3 requests");
    expect(requestRefusal({ message: 'duplicate key value violates unique constraint "x"' }).code).toBe("unknown");
    expect(requestRefusal(new TypeError("Failed to fetch")).code).toBe("network");
  });
  it("the website says 'Reload the page' where the app says 'Pull down'; nothing else differs", () => {
    expect(requestRefusal({ message: "request_not_pending" }).text).toBe("This request was already answered or closed. Reload the page.");
    expect(requestRefusal({ message: "stale_request" }).text).toBe("This request changed in the meantime. Reload the page.");
    for (const [k, v] of Object.entries(REQUEST_WORDS)) {
      if (["request_not_pending", "stale_request", "network", "unknown"].includes(k)) continue;
      expect(requestRefusal({ message: k }).text).toBe(v);
    }
  });
  // The app's file exists on the integration branch (aux/096-integration + this): there the words must be the app's, key for key.
  const APP = "mobile/lib/coach/requests.ts";
  it.runIf(existsSync(APP))("the website's words are the app's, character for character (integration branch)", () => {
    const src = readFileSync(APP, "utf8");
    const block = src.slice(src.indexOf("export const REQUEST_WORDS"), src.indexOf("};", src.indexOf("export const REQUEST_WORDS")));
    const app = Object.fromEntries([...block.matchAll(/^\s+([a-z_]+): (?:"([^"]*)"|`([^`]*)`),?$/gm)].map((m) => [m[1], (m[2] ?? m[3]).replace("${NOTE_MAX}", "300")]));
    expect(Object.keys(app).sort()).toEqual(Object.keys(REQUEST_WORDS).sort());
    expect(app).toEqual(REQUEST_WORDS);
  });
});

describe("lesson requests: status, limits and offered times", () => {
  it("a waiting request past its expiry reads 'expired' before the tick writes it; only waiting ones count", () => {
    const rows = [
      { status: "pending" as const, expires_at: iso(NOW + H), coach_id: "a" },
      { status: "pending" as const, expires_at: iso(NOW - 1), coach_id: "a" },
      { status: "withdrawn" as const, expires_at: iso(NOW + H), coach_id: "b" },
      { status: "pending" as const, expires_at: iso(NOW + 2 * H), coach_id: "b" },
    ];
    expect(effectiveStatus(rows[1], NOW)).toBe("expired");
    expect(pendingCount(rows, NOW)).toBe(2);
    expect(pendingCount(rows, NOW, "a")).toBe(1);
  });
  it("checks before sending, in the app's order: pair, then 3 waiting, then the start window, then the note", () => {
    const ok = new Date(NOW + 2 * H);
    expect(requestProblem(ok, "", NOW, 3, 1)).toBe(REQUEST_WORDS.request_limit_coach);
    expect(requestProblem(ok, "", NOW, 3, 0)).toBe(REQUEST_WORDS.request_limit);
    expect(requestProblem(new Date(NOW + MIN_LEAD_MS), "", NOW, 0, 0)).toBe(REQUEST_WORDS.request_in_past);
    expect(requestProblem(new Date(NOW + MAX_AHEAD_MS + 1), "", NOW, 0, 0)).toBe(REQUEST_WORDS.request_in_past);
    expect(requestProblem(ok, "x".repeat(301), NOW, 0, 0)).toBe(REQUEST_WORDS.bad_note);
    expect(requestProblem(ok, "x".repeat(300), NOW, 2, 0)).toBeNull();
  });
  it("start times: every 30 min from a free period's start while the lesson ends inside it; more than 30 min ahead; no duplicates", () => {
    const free = [{ starts_at: iso(NOW + 15 * 60_000), ends_at: iso(NOW + 3 * H) }, { starts_at: iso(NOW + 2 * H), ends_at: iso(NOW + 3 * H) }];
    const s60 = startTimes(free, 60, NOW).map((d) => (d.getTime() - NOW) / 60_000);
    expect(s60).toEqual([45, 75, 105, 120]);   // 15 is too soon; 135 + 60 > 180
    const s90 = startTimes(free, 90, NOW).map((d) => (d.getTime() - NOW) / 60_000);
    expect(s90).toEqual([45, 75]);
    expect(startTimes([{ starts_at: iso(NOW + 30 * 86_400_000), ends_at: iso(NOW + 30 * 86_400_000 + 4 * H) }], 60, NOW)).toEqual([]);
  });
});

describe("lesson requests: the calls the app makes, with the same arguments", () => {
  const rec = (answer: { data: unknown; error: unknown }) => {
    const calls: [string, Record<string, unknown>][] = [];
    const c: RpcClient = { rpc: (fn, args) => { calls.push([fn, args]); return Promise.resolve(answer as never); } };
    return { c, calls };
  };
  it("request_lesson / withdraw_lesson_request / decide_lesson_request", async () => {
    const a = rec({ data: "r1", error: null });
    const start = new Date(NOW + 2 * H);
    expect(await requestLesson(a.c, { coachId: "c", offeringId: "o", start, placeClubId: "k", note: "  hi  ", token: "t" })).toEqual({ ok: true, value: "r1" });
    expect(a.calls[0]).toEqual(["request_lesson", { p_coach: "c", p_offering: "o", p_start: start.toISOString(), p_place_club: "k", p_note: "hi", p_token: "t" }]);
    const b = rec({ data: null, error: { message: "availability_changed" } });
    expect(await decideRequest(b.c, { id: "r", rev: 2 }, true, "ignored")).toEqual({ ok: false, code: "availability_changed", text: REQUEST_WORDS.availability_changed });
    expect(b.calls[0]).toEqual(["decide_lesson_request", { p_request: "r", p_accept: true, p_reason: null, p_rev: 2 }]);
    const w = rec({ data: null, error: null });
    expect(await withdrawRequest(w.c, "r")).toEqual({ ok: true, value: null });
    expect(w.calls[0]).toEqual(["withdraw_lesson_request", { p_request: "r" }]);
  });
  it("my_lesson_requests: split by role, sorted by start; a database without the functions hides the feature", async () => {
    const row = (id: string, role: string, at: string) => ({ id, role, starts_at: at, price_usd: "25.00", minutes: 60, rev: 1, status: "pending", expires_at: at });
    const r = await readRequests(rec({ data: [row("b", "player", "2027-01-12"), row("a", "player", "2027-01-11"), row("c", "coach", "2027-01-11")], error: null }).c);
    expect(r?.mine.map((x) => x.id)).toEqual(["a", "b"]);
    expect(r?.toMe.map((x) => x.id)).toEqual(["c"]);
    expect(r?.mine[0].price_usd).toBe(25);
    expect(await readRequests(rec({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }).c)).toBeNull();
    expect(notDeployed({ code: "42883" })).toBe(true);
    await expect(readRequests(rec({ data: null, error: { code: "08006", message: "connection" } }).c)).rejects.toThrow();
  });
  it("Activity: a request opens the coach's Today; a declined or expired one opens My lessons", () => {
    expect(noticeHref({ kind: "lesson_request", match_id: null, booking_id: null })).toBe("/coach/workspace?tab=today");
    expect(noticeHref({ kind: "lesson_request_update", match_id: null, booking_id: null })).toBe("/lessons");
  });
});

describe("CR-3 words (Paul, 21 Dec): one player, never two lessons at once", () => {
  it("requests: client_time_taken (the coach accepting), player_time_taken (the player sending), a deadlock is a retry", () => {
    expect(requestRefusal({ message: "client_time_taken" }).text).toMatch(/^This player already has a lesson at that time/);
    expect(requestRefusal({ message: "player_time_taken" }).text).toBe("You already have a lesson at that time. Choose another time.");
    expect(requestRefusal({ code: "40P01", message: "deadlock detected" })).toEqual({ code: "try_again", text: REQUEST_WORDS.try_again });
    expect(requestRefusal({ message: "ERROR: deadlock detected" }).code).toBe("try_again");
  });
});

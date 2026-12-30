/**
 * Player-initiated lesson requests (COACH-BOOKING-PLAN.md, 20 Dec; missing against spec v0.1 "book a coach").
 * ISOLATED DEVELOPMENT: not in any release candidate. The server half is Main's (proposal in the plan §3); until the
 * database has these functions every read answers PGRST202 and the feature stays hidden (`available: false`).
 *
 * Model (Paul's PROVISIONAL requirements, 20 Dec; his product approval comes before any integration):
 *   - the player REQUESTS a time from the coach's free windows; the coach ACCEPTS or DECLINES;
 *   - a request EXPIRES 24 h after it is sent or at the requested start, whichever is first (server; the app also shows
 *     a pending request past that moment as expired, so a late server tick never shows a dead request as waiting);
 *   - at most 3 PENDING requests per player across all coaches (server refuses `request_limit`; the app says so first);
 *   - at most 1 PENDING request per player-coach pair (server: partial unique index, `request_limit_coach`; the app says so first);
 *   - individual lessons only (no group lessons in this version);
 *   - acceptance atomically prevents overlapping confirmed lessons (server, under the lessons exclusion: `coach_time_taken`);
 *   - the player may WITHDRAW a pending request;
 *   - nothing is paid in the app; no court is booked automatically.
 *
 * Proposed contract (names are literal so mobile-stage-compat can check them once the stage exists):
 *   my_lesson_requests() → rows (both roles; expires_at = least(created_at + 24 h, starts_at))
 *   request_lesson(p_coach, p_offering, p_start, p_place_club, p_note, p_token) → request id   (same token = same request)
 *   withdraw_lesson_request(p_request)            decide_lesson_request(p_request, p_accept, p_reason, p_rev) → lesson id | null
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../supabase";


type Res = PromiseLike<{ data: unknown; error: unknown }>;
export type RpcClient = { rpc(fn: string, args: Record<string, unknown>): Res };
const client = supabase as unknown as RpcClient;

export type RequestStatus = "pending" | "accepted" | "declined" | "withdrawn" | "expired";
export type LessonRequest = {
  id: string; role: "player" | "coach"; coach_id: string; coach_name: string; player_name: string;
  sport: string; minutes: number; price_cents: number; starts_at: string; place: string | null; note: string | null;
  status: RequestStatus; decline_reason: string | null; lesson_id: string | null; rev: number; expires_at: string;
};
export type Requests = { available: false } | { available: true; mine: LessonRequest[]; toMe: LessonRequest[] };
export type Done<T = null> = { ok: true; value: T } | { ok: false; code: string; text: string };

export const MAX_PENDING = 3;
export const REQUEST_TTL_MS = 24 * 3_600_000;
/** When a request sent at `sent` for a lesson starting at `start` stops waiting: 24 h later or at the start, the earlier. */
export const requestExpiry = (sent: Date, start: Date) => new Date(Math.min(sent.getTime() + REQUEST_TTL_MS, start.getTime()));
/** The status to show: a pending request past its expiry is expired, whatever the server tick has written yet. */
export const effectiveStatus = (r: Pick<LessonRequest, "status" | "expires_at">, now = Date.now()): RequestStatus =>
  r.status === "pending" && Date.parse(r.expires_at) <= now ? "expired" : r.status;
/** The player's requests still waiting (the limit counts these); with `coachId`, those with that coach only. */
export const pendingCount = (mine: readonly Pick<LessonRequest, "status" | "expires_at" | "coach_id">[], now = Date.now(), coachId?: string) =>
  mine.filter((r) => effectiveStatus(r, now) === "pending" && (coachId === undefined || r.coach_id === coachId)).length;

export const DECLINE_REASONS = ["Not available then", "Fully booked", "Please message me first"] as const;
export const NOTE_MAX = 300;
export const REQUEST_WORDS: Record<string, string> = {
  sport_no_lessons: "Lessons aren't offered for this activity.",   // Main dev/126 (capabilities)
  coach_time_taken: "The coach is no longer free at that time. Choose another time.",
  // the coach accepting: the lessons exclusion refused the new lesson (create_lesson's own code for the same refusal)
  lesson_overlap: "You already have a lesson at that time. Decline this request, or move the other lesson first.",
  // CR-3 (Paul, 21 Dec): one player never has two confirmed lessons at once, whatever the coaches
  client_time_taken: "This player already has a lesson at that time. Decline the request, or ask them for another time.",
  player_time_taken: "You already have a lesson at that time. Choose another time.",
  try_again: "Someone changed these lessons at the same moment, so nothing was saved. Try again.",
  // the coach accepting: the request is no longer inside the coach's offered hours (hours changed or a day off since)
  availability_changed: "This time is no longer inside your hours. Decline the request, or change your hours first.",
  request_limit: "You already have 3 requests waiting. Wait for an answer or withdraw one.",
  request_limit_coach: "You already have a request waiting with this coach. Wait for their answer, or withdraw it in My lessons.",
  group_not_requestable: "Group lessons can't be requested yet. Message the coach instead.",
  request_expired: "This request expired: the coach didn't answer in time.",
  request_duplicate: "You already asked for this time.",
  request_not_pending: "This request was already answered or closed. Pull down to reload.",
  stale_request: "This request changed in the meantime. Pull down to reload.",
  coach_not_listed: "This coach is not taking requests right now.",
  // Main 0173 (dev/101-lesson-place-active 4787af0f): a hidden or retired club refuses lessons and requests
  place_unavailable: "This club isn't taking lessons right now. Choose another place.",
  own_coach: "You can't request a lesson from yourself.",
  request_in_past: "Choose a time at least 30 minutes from now and within the next 4 weeks.",
  bad_note: `Keep the note under ${NOTE_MAX} characters.`,
  blocked: "This can't be done: one of you has blocked the other.",
  age_not_confirmed: "Confirm that you are 18 or older first (Profile).",
  rules_not_accepted: "Accept the community rules first (Profile).",
  account_suspended: "Your account is suspended.",
  forbidden: "You can't do this with this account.",
  slow_down: "Too many requests at once. Wait a minute and try again.",
  not_a_coach: "Only the coach can answer this request.",
  not_found: "This request is no longer available.",
  network: "No connection. Check it and try again.",
  unknown: "That didn't work. Try again.",
};
export const STATUS_LABEL: Record<RequestStatus, string> = {
  pending: "Waiting for the coach", accepted: "Accepted: see it in your lessons", declined: "Declined",
  withdrawn: "Withdrawn", expired: "No answer in time",
};

export function requestRefusal(error: unknown): { code: string; text: string } {
  const m = typeof error === "string" ? error : ((error as { message?: string } | null)?.message ?? "");
  if ((error as { code?: string } | null)?.code === "40P01" || /deadlock detected/i.test(m)) return { code: "try_again", text: REQUEST_WORDS.try_again };
  const code = Object.keys(REQUEST_WORDS).sort((a, b) => b.length - a.length).find((k) => new RegExp(`(^|[^a-z_])${k}([^a-z_]|$)`).test(m))
    ?? (/fetch|network|timeout/i.test(m) ? "network" : "unknown");
  return { code, text: REQUEST_WORDS[code] };
}
/** The database does not have the request functions yet (PostgREST "function not found"). */
export const notDeployed = (error: unknown) => (error as { code?: string } | null)?.code === "PGRST202";

const STATUSES: RequestStatus[] = ["pending", "accepted", "declined", "withdrawn", "expired"];
function parseRow(x: unknown): LessonRequest {
  if (!x || typeof x !== "object") throw new Error("unexpected answer");
  const o = x as Record<string, unknown>;
  const str = (k: string) => { if (typeof o[k] !== "string") throw new Error(`unexpected answer: ${k}`); return o[k] as string; };
  const opt = (k: string) => (o[k] == null ? null : str(k));
  const num = (k: string) => { const v = typeof o[k] === "string" ? Number(o[k]) : o[k]; if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`unexpected answer: ${k}`); return v; };
  const status = str("status") as RequestStatus;
  if (!STATUSES.includes(status)) throw new Error("unexpected answer: status");
  const role = str("role");
  if (role !== "player" && role !== "coach") throw new Error("unexpected answer: role");
  return { id: str("id"), role, coach_id: str("coach_id"), coach_name: str("coach_name"), player_name: str("player_name"), sport: str("sport"),
    minutes: num("minutes"), price_cents: Math.round(num("price_usd") * 100), starts_at: str("starts_at"), place: opt("place"), note: opt("note"),
    status, decline_reason: opt("decline_reason"), lesson_id: opt("lesson_id"), rev: num("rev"), expires_at: str("expires_at") };
}

export async function readRequests(c: RpcClient = client): Promise<Requests> {
  const { data, error } = await c.rpc("my_lesson_requests", {});
  if (error) { if (notDeployed(error)) return { available: false }; throw new Error(requestRefusal(error).text); }
  const rows = (Array.isArray(data) ? data : []).map(parseRow).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { available: true, mine: rows.filter((r) => r.role === "player"), toMe: rows.filter((r) => r.role === "coach") };
}

async function run<T>(q: () => Res, parse: (d: unknown) => T): Promise<Done<T>> {
  try {
    const { data, error } = await q();
    if (error) return { ok: false, ...requestRefusal(error) };
    return { ok: true, value: parse(data) };
  } catch (e) { return { ok: false, ...requestRefusal(e) }; }
}
const idOf = (d: unknown) => { const v = Array.isArray(d) ? d[0] : d; if (typeof v !== "string") throw new Error("unexpected answer"); return v; };

export type RequestInput = { coachId: string; offeringId: string; start: Date; placeClubId: string | null; note: string; token: string };
/** Checked before sending (the server checks all of it again). `pending`: the player's requests still waiting. */
export function requestProblem(r: RequestInput, now = Date.now(), pending = 0, pendingWithCoach = 0): string | null {
  if (pendingWithCoach >= 1) return REQUEST_WORDS.request_limit_coach;
  if (pending >= MAX_PENDING) return REQUEST_WORDS.request_limit;
  if (r.start.getTime() <= now + MIN_LEAD_MS || r.start.getTime() > now + MAX_AHEAD_MS) return REQUEST_WORDS.request_in_past;
  if (r.note.trim().length > NOTE_MAX) return REQUEST_WORDS.bad_note;
  return null;
}
export const requestLesson = (r: RequestInput, c: RpcClient = client) =>
  run(() => c.rpc("request_lesson", { p_coach: r.coachId, p_offering: r.offeringId, p_start: r.start.toISOString(), p_place_club: r.placeClubId,
    p_note: r.note.trim() || null, p_token: r.token }), idOf);
export const withdrawRequest = (id: string, c: RpcClient = client) => run(() => c.rpc("withdraw_lesson_request", { p_request: id }), () => null);
export const decideRequest = (r: Pick<LessonRequest, "id" | "rev">, accept: boolean, reason: string | null, c: RpcClient = client) =>
  run(() => c.rpc("decide_lesson_request", { p_request: r.id, p_accept: accept, p_reason: accept ? null : reason, p_rev: r.rev }),
    (d) => (accept ? idOf(d) : null));

/** The server's window for a request's start (Main's 0163): more than 30 minutes ahead, at most 28 days ahead. */
export const MIN_LEAD_MS = 30 * 60_000;
export const MAX_AHEAD_MS = 28 * 86_400_000;
const STEP_MS = 30 * 60_000;

/** A free period of the coach (coach_free_times row): offered hours at the club, minus every lesson, minus the past. */
export type FreePeriod = { starts_at: string; ends_at: string };
/**
 * CR-2 (Main, 21 Dec): start times come from the server's own `coach_free_times` (the coach's workspace hours and days
 * off, minus booked lessons), as on the website. Every 30 minutes (on :00/:30; Lebanon's offsets are whole hours) from
 * the start of a free period while the lesson still ends inside it, and only inside the server's request window, so a
 * time offered here is refused only if something changed after it was read.
 */
export function freeStarts(free: readonly FreePeriod[], minutes: number, now = Date.now()): Date[] {
  const out = new Set<number>();
  for (const f of free) {
    const a = Date.parse(f.starts_at), b = Date.parse(f.ends_at);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    for (let t = Math.ceil(a / STEP_MS) * STEP_MS; t + minutes * 60_000 <= b; t += STEP_MS)
      if (t > now + MIN_LEAD_MS && t <= now + MAX_AHEAD_MS) out.add(t);
  }
  return [...out].sort((x, y) => x - y).map((t) => new Date(t));
}
/** The same starts grouped by the club's local day, in order: [{ day: "2027-01-05", times: ["17:00", …] }]. */
export function startsByDay(starts: readonly Date[], tz: string): { day: string; times: { label: string; at: Date }[] }[] {
  const dayOf = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const out: { day: string; times: { label: string; at: Date }[] }[] = [];
  for (const at of starts) {
    const day = dayOf.format(at);
    let g = out[out.length - 1];
    if (!g || g.day !== day) { g = { day, times: [] }; out.push(g); }
    g.times.push({ label: hm.format(at), at });
  }
  return out;
}
export const FREE_DAYS = 7;
/** The coach's free periods at a club for the next 7 days; `available: false` while the server has no such function. */
export async function readFreeTimes(coachId: string, clubId: string | null, from: string, c: RpcClient = client):
  Promise<{ available: false } | { available: true; free: FreePeriod[] }> {
  const { data, error } = await c.rpc("coach_free_times", { p_coach: coachId, p_club: clubId, p_from: from, p_days: FREE_DAYS });
  if (error) { if (notDeployed(error)) return { available: false }; throw new Error(requestRefusal(error).text); }
  const rows = Array.isArray(data) ? data : [];
  return { available: true, free: rows.filter((r): r is FreePeriod => !!r && typeof (r as FreePeriod).starts_at === "string" && typeof (r as FreePeriod).ends_at === "string") };
}
export const freeTimesKey = (coachId: string, clubId: string | null, from: string) => ["coach-free-times", coachId, clubId, from] as const;
export function useCoachFreeTimes(coachId: string, clubId: string | null, from: string, enabled: boolean) {
  return useQuery({ queryKey: freeTimesKey(coachId, clubId, from), enabled, staleTime: 30_000, queryFn: () => readFreeTimes(coachId, clubId, from) });
}

// ---------------------------------------------------------------- React Query hook (shared by the three screens)
export const lessonRequestsKey = ["lesson-requests"] as const;
/** Both sides of my requests; `available: false` while the server has no request functions (feature hidden). */
export function useLessonRequests(enabled: boolean) {
  return useQuery({ queryKey: lessonRequestsKey, enabled, staleTime: 30_000, queryFn: () => readRequests() });
}

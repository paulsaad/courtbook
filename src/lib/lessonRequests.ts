/**
 * Player-initiated lesson requests (0163, DEVELOPMENT ONLY: not in any release). The website half of the contract Aux's
 * app implements in mobile/lib/coach/requests.ts. The database decides everything; this module only words, counts and
 * offers times. Paul's rules (20 Dec):
 *   - the player REQUESTS a time inside the coach's free times; the coach ACCEPTS or DECLINES (no instant booking);
 *   - a request EXPIRES 24 h after it is sent or at the requested start, whichever is first;
 *   - at most 3 PENDING requests per player; at most 1 PENDING request per player and coach;
 *   - repeated requests are slowed (server: 10 sent per player and 3 to one coach in 24 h, withdrawn ones included);
 *   - individual lessons only; the player may WITHDRAW; no online payment;
 *   - accepting re-checks expiry and the coach's current availability, and never creates overlapping lessons.
 * The words are the app's, character for character (lessonRequests.test.ts compares them when the app's file is present).
 */
export type RpcClient = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }> };

export type RequestStatus = "pending" | "accepted" | "declined" | "withdrawn" | "expired";
export type LessonRequest = {
  id: string; role: "player" | "coach"; coach_id: string; coach_name: string | null; player_name: string | null;
  sport: string; minutes: number; price_usd: number; starts_at: string; place: string | null; note: string | null;
  status: RequestStatus; decline_reason: string | null; lesson_id: string | null; rev: number; expires_at: string;
};
export type Done<T = null> = { ok: true; value: T } | { ok: false; code: string; text: string };

export const MAX_PENDING = 3;
export const NOTE_MAX = 300;
/** The server's window for a request's start (0163): more than 30 minutes ahead, at most 28 days ahead. */
export const MIN_LEAD_MS = 30 * 60_000;
export const MAX_AHEAD_MS = 28 * 86_400_000;
export const DECLINE_REASONS = ["Not available then", "Fully booked", "Please message me first"] as const;

export const REQUEST_WORDS: Record<string, string> = {
  coach_time_taken: "The coach is no longer free at that time. Choose another time.",
  lesson_overlap: "You already have a lesson at that time. Decline this request, or move the other lesson first.",
  client_time_taken: "This player already has a lesson at that time. Decline the request, or ask them for another time.",
  player_time_taken: "You already have a lesson at that time. Choose another time.",
  try_again: "Someone changed these lessons at the same moment, so nothing was saved. Try again.",
  availability_changed: "This time is no longer inside your hours. Decline the request, or change your hours first.",
  request_limit: "You already have 3 requests waiting. Wait for an answer or withdraw one.",
  request_limit_coach: "You already have a request waiting with this coach. Wait for their answer, or withdraw it in My lessons.",
  group_not_requestable: "Group lessons can't be requested yet. Message the coach instead.",
  request_expired: "This request expired: the coach didn't answer in time.",
  request_duplicate: "You already asked for this time.",
  request_not_pending: "This request was already answered or closed. Pull down to reload.",
  stale_request: "This request changed in the meantime. Pull down to reload.",
  coach_not_listed: "This coach is not taking requests right now.",
  // 0173 (Main, dev/101-lesson-place-active): a hidden or retired club refuses requests; the same words as the app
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
/** The website says "reload the page" where the app says "pull down" (the only wording that differs, by medium). */
const WEB_WORDS: Record<string, string> = {
  request_not_pending: "This request was already answered or closed. Reload the page.",
  stale_request: "This request changed in the meantime. Reload the page.",
};
export const STATUS_LABEL: Record<RequestStatus, string> = {
  pending: "Waiting for the coach", accepted: "Accepted: see it in your lessons", declined: "Declined",
  withdrawn: "Withdrawn", expired: "No answer in time",
};

/** A refusal's code and the website's words for it (the app's, except the reload wording). */
export function requestRefusal(error: unknown): { code: string; text: string } {
  const m = typeof error === "string" ? error : ((error as { message?: string } | null)?.message ?? "");
  // two changes to the same players' lessons at the same moment: one call failed whole (Postgres 40P01)
  if ((error as { code?: string } | null)?.code === "40P01" || /deadlock detected/i.test(m)) return { code: "try_again", text: REQUEST_WORDS.try_again };
  const code = Object.keys(REQUEST_WORDS).sort((a, b) => b.length - a.length).find((k) => new RegExp(`(^|[^a-z_])${k}([^a-z_]|$)`).test(m))
    ?? (/fetch|network|timeout/i.test(m) ? "network" : "unknown");
  return { code, text: WEB_WORDS[code] ?? REQUEST_WORDS[code] };
}
/** The database has no request functions (PostgREST "function not found"): the feature stays hidden. */
export const notDeployed = (error: unknown) => {
  const c = (error as { code?: string } | null)?.code;
  return c === "PGRST202" || c === "42883";
};

/** The status to show: a pending request past its expiry is expired, whatever the server tick has written yet. */
export const effectiveStatus = (r: Pick<LessonRequest, "status" | "expires_at">, now: number): RequestStatus =>
  r.status === "pending" && Date.parse(r.expires_at) <= now ? "expired" : r.status;
/** The player's requests still waiting; with `coachId`, those with that coach only. */
export const pendingCount = (mine: readonly Pick<LessonRequest, "status" | "expires_at" | "coach_id">[], now: number, coachId?: string) =>
  mine.filter((r) => effectiveStatus(r, now) === "pending" && (coachId === undefined || r.coach_id === coachId)).length;

/** Checked before sending, in the same order as the app (the server checks all of it again). */
export function requestProblem(start: Date, note: string, now: number, pending: number, pendingWithCoach: number): string | null {
  if (pendingWithCoach >= 1) return REQUEST_WORDS.request_limit_coach;
  if (pending >= MAX_PENDING) return REQUEST_WORDS.request_limit;
  if (start.getTime() <= now + MIN_LEAD_MS || start.getTime() > now + MAX_AHEAD_MS) return REQUEST_WORDS.request_in_past;
  if (note.trim().length > NOTE_MAX) return REQUEST_WORDS.bad_note;
  return null;
}

/**
 * Start instants a player may pick inside the coach's free times (coach_free_times rows, already minus the coach's
 * lessons): every 30 minutes from a free period's start while the lesson still ends inside it, and only inside the
 * server's window, so a time offered here is refused only if something changed after the page was read.
 */
export function startTimes(free: readonly { starts_at: string; ends_at: string }[], minutes: number, now: number): Date[] {
  const out = new Map<number, Date>();
  for (const f of free) {
    const a = Date.parse(f.starts_at), b = Date.parse(f.ends_at);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    for (let t = a; t + minutes * 60_000 <= b; t += 30 * 60_000) {
      if (t > now + MIN_LEAD_MS && t <= now + MAX_AHEAD_MS) out.set(t, new Date(t));
    }
  }
  return [...out.values()].sort((x, y) => x.getTime() - y.getTime());
}

// ---------------------------------------------------------------- calls (the same names and arguments as the app)
async function run<T>(q: () => PromiseLike<{ data: unknown; error: unknown }>, parse: (d: unknown) => T): Promise<Done<T>> {
  try {
    const { data, error } = await q();
    if (error) return { ok: false, ...requestRefusal(error) };
    return { ok: true, value: parse(data) };
  } catch (e) { return { ok: false, ...requestRefusal(e) }; }
}
const idOf = (d: unknown) => { const v = Array.isArray(d) ? d[0] : d; if (typeof v !== "string") throw new Error("unexpected answer"); return v; };

export type RequestInput = { coachId: string; offeringId: string; start: Date; placeClubId: string | null; note: string; token: string };
export const requestLesson = (c: RpcClient, r: RequestInput) =>
  run(() => c.rpc("request_lesson", { p_coach: r.coachId, p_offering: r.offeringId, p_start: r.start.toISOString(), p_place_club: r.placeClubId,
    p_note: r.note.trim() || null, p_token: r.token }), idOf);
export const withdrawRequest = (c: RpcClient, id: string) => run(() => c.rpc("withdraw_lesson_request", { p_request: id }), () => null);
export const decideRequest = (c: RpcClient, r: Pick<LessonRequest, "id" | "rev">, accept: boolean, reason: string | null) =>
  run(() => c.rpc("decide_lesson_request", { p_request: r.id, p_accept: accept, p_reason: accept ? null : reason, p_rev: r.rev }),
    (d) => (accept ? idOf(d) : null));

/** Both sides of my requests; `null` while the database has no request functions (the feature stays hidden). */
export async function readRequests(c: RpcClient): Promise<{ mine: LessonRequest[]; toMe: LessonRequest[] } | null> {
  const { data, error } = await c.rpc("my_lesson_requests", {});
  if (error) { if (notDeployed(error)) return null; throw new Error(requestRefusal(error).text); }
  const rows = ((Array.isArray(data) ? data : []) as LessonRequest[]).map((r) => ({ ...r, price_usd: Number(r.price_usd), minutes: Number(r.minutes), rev: Number(r.rev) }))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { mine: rows.filter((r) => r.role === "player"), toMe: rows.filter((r) => r.role === "coach") };
}

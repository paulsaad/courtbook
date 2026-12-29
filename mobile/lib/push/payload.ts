/**
 * Push payloads (CONTRACT-080 §5, plan §3.1). IDs only, never text: the lock screen shows the four generic D10 texts,
 * set by the server. Anything that does not match exactly is ignored (and opens nothing).
 *
 *   notice  {v:1, t:"n", id, r, k, b?, m?, a?, c?, l?, ca?, p, g}   (a: club application id, c: club id; 17 Dec, account alerts;
 *           l: lesson id, ca: coach application id; 18 Dec, s12 0159)
 *   chat    {v:1, t:"c", m, s, p, g}
 *   sync    {v:1, t:"r", p, g, badge, clear:[{n, r} | {c, s}]}   (at most 50 clear items)
 */
export type NoticePush = { t: "n"; id: string; r: number; k: string; b: string | null; m: string | null; p: string; g: number; a?: string | null; c?: string | null; l?: string | null; ca?: string | null };
export type ChatPush = { t: "c"; m: string; s: number; p: string; g: number };
export type ClearItem = { n: string; r: number } | { c: string; s: number };
export type SyncPush = { t: "r"; p: string; g: number; badge: number; clear: ClearItem[] };
export type Push = NoticePush | ChatPush | SyncPush;

export const CLEAR_MAX = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;
const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
/** Android delivers data values as strings: "12" is accepted as 12, nothing else. */
const num = (v: unknown): number | null => (int(v) ? v : typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : null);

export function parsePush(raw: unknown): Push | null {
  if (typeof raw !== "object" || raw === null) return null;
  const d = raw as Record<string, unknown>;
  if (num(d.v) !== 1 || !str(d.p)) return null;
  const g = num(d.g);
  if (g === null) return null;
  if (d.t === "n") {
    const r = num(d.r);
    if (!str(d.id) || r === null || !str(d.k)) return null;
    const b = d.b == null ? null : str(d.b) ? d.b : undefined;
    const m = d.m == null ? null : str(d.m) ? d.m : undefined;
    const a = d.a == null ? null : str(d.a) ? d.a : undefined;
    const c = d.c == null ? null : str(d.c) ? d.c : undefined;
    const l = d.l == null ? null : str(d.l) ? d.l : undefined;      // s12 (0159): the lesson
    const ca = d.ca == null ? null : str(d.ca) ? d.ca : undefined;  // s12 (0159): the coach application
    if (b === undefined || m === undefined || a === undefined || c === undefined || l === undefined || ca === undefined) return null;
    return { t: "n", id: d.id, r, k: d.k, b, m, a, c, l, ca, p: d.p, g };
  }
  if (d.t === "c") {
    const s = num(d.s);
    if (!str(d.m) || s === null) return null;
    return { t: "c", m: d.m, s, p: d.p, g };
  }
  if (d.t === "r") {
    const badge = num(d.badge);
    let list: unknown = d.clear;
    if (typeof list === "string") { try { list = JSON.parse(list); } catch { return null; } }   // Android: a JSON string
    if (badge === null || !Array.isArray(list) || list.length > CLEAR_MAX) return null;
    const clear: ClearItem[] = [];
    for (const x of list) {
      const o = (x ?? {}) as Record<string, unknown>;
      const r = num(o.r), s = num(o.s);
      if (str(o.n) && r !== null) clear.push({ n: o.n, r });
      else if (str(o.c) && s !== null) clear.push({ c: o.c, s });
      else return null;
    }
    return { t: "r", p: d.p, g, badge, clear };
  }
  return null;
}

/**
 * P-801 (Main's 0135, 9 Dec): a token-possession challenge {v:1, t:"v", i: claiming installation, n: 64-hex nonce}.
 * Data-only: no title, no body. It is deliberately NOT a `Push`: parsePush returns null for it, so it is never shown,
 * counted, cleared or routed; only parseProofPush reads it, and the app answers only when `i` is ITS OWN installation
 * (a hostile claim's challenge lands on the owner's phone, names another installation, and is ignored).
 */
export type ProofPush = { t: "v"; i: string; n: string };
const NONCE = /^[0-9a-f]{64}$/;
export function parseProofPush(raw: unknown): ProofPush | null {
  if (typeof raw !== "object" || raw === null) return null;
  const d = raw as Record<string, unknown>;
  if (num(d.v) !== 1 || d.t !== "v" || typeof d.i !== "string" || !UUID.test(d.i) || typeof d.n !== "string" || !NONCE.test(d.n)) return null;
  return { t: "v", i: d.i.toLowerCase(), n: d.n };
}

/** 17 Dec: the club application kinds (the decision to the applicant; a submission to MatchSlot's administrators). */
export const APPLICATION_DECISION_KIND = "club_application";
export const APPLICATION_SUBMITTED_KIND = "club_application_submitted";
/** 18 Dec: administrator-only notices; the tap opens the Bell, whose row links to the website page (lib/activity). */
const ADMIN_KINDS = new Set(["coach_reported", "photo_reported", "notice_delivery_failed"]);
/** Booking kinds open the booking; game kinds the game (a join request with its requests in view); unknown → the Bell. */
const BOOKING_KINDS = new Set(["booking_confirmed", "booking_changed", "booking_cancelled", "booking_cancelled_platform"]);
export type PushTarget =
  | { pathname: "/booking/[id]" | "/game/[id]" | "/chat/[id]"; params: { id: string; focus?: "requests" } }
  | { pathname: "/activity" | "/" | "/bookings" | "/club-applications" | "/profile" | "/my-lessons" | "/register-coach" | "/coach-ws/today" | "/messages"; params?: undefined }
  | { pathname: "/coach-lesson/[id]" | "/lesson-chat/[id]"; params: { id: string } }
  | { pathname: "/club-applications/[id]"; params: { id: string; from: "notice" } }
  | { pathname: "/desk"; params: { club: string } };

/**
 * Where a tap goes (plan §3.3). Another account's payload (p ≠ the signed-in id, or nobody signed in) opens Home and
 * shows nothing of it (O7). Opening never marks, reserves, cancels, pays or accepts anything: it only navigates.
 */
export function pushTarget(push: Push | null, signedIn: string | null): PushTarget {
  if (!push || push.t === "r" || !signedIn || push.p !== signedIn) return { pathname: "/" };
  // WS9 (overnight 7→8 Dec): ids the server sends are UUIDs; anything else (a malformed or crafted payload) never
  // becomes a route parameter. A chat without one opens Home; a notice without a usable id opens the Bell.
  if (push.t === "c") return UUID.test(push.m) ? { pathname: "/chat/[id]", params: { id: push.m } } : { pathname: "/" };
  if (push.b !== null && !UUID.test(push.b)) push = { ...push, b: null };
  if (push.m !== null && !UUID.test(push.m)) push = { ...push, m: null };
  if (push.k === "booking_cancelled_platform") return { pathname: "/bookings" };
  // 17 Dec (Paul: lock-screen alerts for club applications, generic text, authenticated destinations). The same places
  // as the Bell row (lib/activity noticeTarget): a decision on the reader's application opens the club's workspace once
  // approved (the workspace shows a club only if the server's my_clubs lists it), else that application (read again from
  // the server, RLS: the applicant only), else the list. A new application for MatchSlot's administrators opens the
  // Bell, whose row links to the website review page (administrators sign in there; no admin screen in the app).
  if (push.k === APPLICATION_DECISION_KIND) {
    if (push.c && UUID.test(push.c)) return { pathname: "/desk", params: { club: push.c } };
    if (push.a && UUID.test(push.a)) return { pathname: "/club-applications/[id]", params: { id: push.a, from: "notice" } };
    return { pathname: "/club-applications" };
  }
  if (push.k === APPLICATION_SUBMITTED_KIND || ADMIN_KINDS.has(push.k)) return { pathname: "/activity" };
  // s12 (0159): a decision on my coach application opens it; lessons: the coach's own notices open that lesson in the
  // workspace, a participant's open My lessons (the player's own figures only); without a usable id, the list
  // s12 (0160): a lesson chat message opens that chat (category messages, payload l)
  if (push.k === "lesson_message") return push.l && UUID.test(push.l) ? { pathname: "/lesson-chat/[id]", params: { id: push.l } } : { pathname: "/messages" };
  if (push.k === "coach_application") return { pathname: "/register-coach" };
  if (push.k === "coach_application_submitted") return { pathname: "/activity" };
  if (push.k === "lesson_left" || push.k === "lesson_booking_unlinked") return push.l && UUID.test(push.l) ? { pathname: "/coach-lesson/[id]", params: { id: push.l } } : { pathname: "/coach-ws/today" };
  if (push.k === "lesson_update" || push.k === "lesson_cancelled") return { pathname: "/my-lessons" };
  if (push.k === "lesson_request") return { pathname: "/coach-ws/today" };          // lesson requests (Main's 0163)
  if (push.k === "lesson_request_update") return { pathname: "/my-lessons" };
  // s11 (0157): photo decisions are pushed too (category account); like their Bell row they open Profile, where the
  // photo's state is read from the server.
  if (push.k === "photo_approved" || push.k === "photo_declined") return { pathname: "/profile" };
  // P1 (7 Dec): booking notices open the booking, also a game's booking; without its id, Bookings (never the game)
  if (BOOKING_KINDS.has(push.k)) return push.b ? { pathname: "/booking/[id]", params: { id: push.b } } : { pathname: "/bookings" };
  if (push.m) return push.k === "join_request"
    ? { pathname: "/game/[id]", params: { id: push.m, focus: "requests" } }
    : { pathname: "/game/[id]", params: { id: push.m } };
  return { pathname: "/activity" };
}

/** The key a delivered notification is replaced and cleared by (collapseId / Android tag): n:<id> or c:<match>. */
export const pushKey = (p: NoticePush | ChatPush) => (p.t === "n" ? `n:${p.id}` : `c:${p.m}`);

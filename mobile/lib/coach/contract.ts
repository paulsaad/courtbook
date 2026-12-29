/**
 * Independent coaching: the app's side of Main's s12 contract (#516 next/090-coaching, 0159_coaching_platform.sql;
 * #510 18 Dec ~01:15Z). Every rule is the server's: the phone offers, the server decides (who may, overlaps, capacity,
 * stale edits), and every refusal comes back in plain words (the website's words, src/lib/types.ts). Amounts are US
 * dollars on the server (numeric(8,2)); the app works in whole cents and converts at the edge. Nothing is charged online.
 *
 * Writes (security definer RPCs):
 *   submit_coach_application(p_id, p_revision, p_data) → {id,status,revision}   withdraw_coach_application(p_id, p_revision)
 *   save_coach_offering / remove_coach_offering        save_coach_qualification / remove_coach_qualification
 *   set_coach_hours(p_weekly)  set_coach_day(p_date, p_available|null, p_start, p_end)
 *   save_coach_client(p_id, p_name, p_phone, p_notes) → id    archive_coach_client(p_id, p_archived)    coach_client_link_code(p_id)
 *   create_lesson(…) → id    update_lesson(p_lesson, p_rev, …) → rev    cancel_lesson(p_lesson, p_rev, p_reason)
 *   add_lesson_participant / remove_lesson_participant    set_lesson_payment(p_participant, p_paid, p_method)
 *   set_lesson_attendance(p_participant, p_attended)
 * Reads: my_coach_application() → {application, coach}; coach_revenue(p_from, p_to); my_lessons(p_from); tables through
 * RLS: coach_offerings, coach_qualifications, coach_clients, lessons, lesson_participants, availability_rules.
 * Profile edits of an approved coach (bio, WhatsApp, price, listed): the coaches row, as the website's coach page does.
 */
import { supabase } from "../supabase";

type Res = PromiseLike<{ data: unknown; error: unknown }>;
export type RpcClient = { rpc(fn: string, args: Record<string, unknown>): Res };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = RpcClient & { from(t: string): any };
const client = supabase as unknown as Db;

export type Done<T = null> = { ok: true; value: T } | { ok: false; code: string; text: string };
export type AppStatus = "submitted" | "changes_requested" | "rejected" | "approved" | "withdrawn";
export type LessonKind = "individual" | "group";
export type PayMethod = "cash" | "transfer" | "other";
/** What an application carries (0159 coach_application_clean). Price in cents here, USD on the server. */
export type CoachFields = { sports: string[]; levels: string[]; town_id: string | null; bio: string; whatsapp: string; price_cents: number | null; declaration: boolean };
export type CoachApplication = { id: string; revision: number; status: AppStatus; reason: string | null; fields: CoachFields; updated_at: string };
export type CoachRow = { id: string; sports: string[]; levels: string[]; town_id: string | null; bio: string; whatsapp: string; price_cents: number | null;
  independent: boolean; active: boolean; blocked: boolean };
export type Coach = { coach_id: string; status: "approved" | "paused" | "blocked"; listed: boolean };
export type Offering = { id: string | null; kind: LessonKind; sport: string; minutes: number; price_cents: number; capacity: number | null };
export type Qualification = { id: string | null; title: string; issuer: string; year: number | null };
export type Participant = { id: string; client_id: string; name: string; price_cents: number; paid_cents: number; method: PayMethod | null; attended: boolean | null };
export type Lesson = {
  id: string; rev: number; kind: LessonKind; sport: string; start: string; minutes: number; capacity: number | null;
  place_club_id: string | null; place_name: string | null; place_text: string | null; status: "scheduled" | "cancelled";
  participants: Participant[]; note: string | null;
};
export type Client = { id: string; name: string; phone: string | null; linked: boolean; notes: string | null; upcoming: number; unpaid_cents: number; last_lesson: string | null };
export type ClientDetail = Client & { history: (Lesson & { mine: Participant })[] };
/** s12 (1fb29326): paid = COLLECTED on the period's lessons, even those cancelled since or with a participant removed
 *  (collected_cancelled is that part); earned, unpaid and lessons count active rows only. */
export type Revenue = { earned_cents: number; paid_cents: number; unpaid_cents: number; unpaid_count: number; collected_cancelled_cents: number; lessons: number;
  by_day: { day: string; earned_cents: number; paid_cents: number }[] };
export type MyLesson = { id: string; start: string; minutes: number; kind: LessonKind; sport: string; coach_name: string; coach_id: string; place: string | null;
  status: "scheduled" | "cancelled"; price_cents: number; paid_cents: number };
export type HourRule = { weekday: number; start: string; end: string };   // weekday 0 = Monday … 6 = Sunday (availability_rules)

/** Refusals in the coach's words (the website's, src/lib/types.ts on #516); never the database's text. */
export const WORDS: Record<string, string> = {
  sport_no_lessons: "Lessons aren't offered for this activity.",   // Main dev/126 (capabilities)
  // Main 0173 (dev/101-lesson-place-active 4787af0f): a hidden or retired club refuses lessons and requests
  place_unavailable: "This club isn't taking lessons right now. Choose another place.",
  // D-M7 (Paul, 26 Dec; Main 0175 v3): the club has not approved this coach (create, accept, move, reschedule)
  coach_not_approved: "This club hasn't approved you as a coach, so you can't schedule lessons there, move lessons to it or add players to them. You can still cancel lessons you already have.",
  coach_sports_required: "Choose at least one sport.",
  coach_sport_unknown: "That sport is not in the list.",
  coach_levels_required: "Choose the levels you coach.",
  coach_town_required: "Choose your town.",
  coach_bio_too_long: "Keep the description under 1,000 characters.",
  coach_whatsapp_invalid: "Enter a WhatsApp number with digits only and the country code, or leave it empty.",
  email_not_confirmed: "Confirm your e-mail address first: open the link we sent you, then try again.",
  link_rate_limited: "Too many wrong codes. Wait an hour, then try again.",
  link_already: "You're already linked to this coach.",
  blocked: "This can't be done: one of you has blocked the other.",
  chat_closed: "This lesson's chat has closed.",
  rules_not_accepted: "Accept the community rules first (Profile).",
  message_not_allowed: "You can't send messages in this chat.",
  slow_down: "You're sending messages too fast. Wait a moment.",
  bad_message: "Write a message of up to 1,000 characters.",
  account_suspended: "Your account is suspended.",
  coach_price_invalid: "Enter a price between 0 and 1,000 USD.",
  coach_declaration_required: "Tick the declaration to send.",
  coach_application_open: "You already have an application in review.",
  coach_application_not_editable: "This application can't be changed now. Pull down to reload.",
  coach_application_not_open: "This application was already decided. Pull down to reload.",
  coach_already_approved: "You are already listed as an independent coach.",
  coach_blocked: "Your coach profile is blocked. Contact MatchSlot.",
  age_not_confirmed: "Confirm that you are 18 or older first (Profile).",
  not_a_coach: "Only an approved coach can do this.",
  lesson_overlap: "This time overlaps another of your lessons.",
  // CR-3 (Paul, 21 Dec): a player never has two confirmed lessons at once, whatever the coaches. The coach's own lessons
  // never overlap (lesson_overlap above), so this one is always another coach's lesson; that coach is not named.
  client_time_taken: "This player already has a lesson with another coach at that time. Choose another time, or leave them out.",
  // the player linking to a coach (accept_coach_client_link): their lessons with that coach clash with another of theirs
  link_time_taken: "You can't link to this coach yet: one of your lessons with them is at the same time as another lesson you have. Ask the coach to move it, then try again.",
  // two changes to the same players' lessons at the same moment (Postgres deadlock 40P01): one call failed whole
  try_again: "Someone changed these lessons at the same moment, so nothing was saved. Try again.",
  lesson_full: "This lesson is full.",
  lesson_in_past: "A lesson can't start in the past.",
  lesson_past: "This lesson is over: only attendance and payments can change.",
  stale_lesson: "This lesson changed in the meantime. It has been reloaded; check it and try again.",
  lesson_cancelled: "This lesson is cancelled.",
  lesson_booking_invalid: "That court booking is not yours or does not cover the lesson's time.",
  lesson_capacity_below_participants: "The capacity can't be lower than the number of participants.",
  bad_lesson_length: "Choose a length between 15 minutes and 8 hours.",
  bad_lesson: "Check the lesson's details.",
  bad_price: "Enter a price of $0 or more.",
  bad_amount: "Enter an amount of $0 or more.",
  bad_method: "Choose how it was paid.",
  paid_above_price: "The amount paid can't be more than the price.",
  hours_overlap: "Two of your time ranges overlap on the same day.",
  bad_hours: "Check the hours: the end must be after the start.",
  link_invalid: "That code is not valid or has expired. Ask your coach for a new one.",
  stale_revision: "This changed in the meantime. Pull down to reload.",
  forbidden: "You can't do this with this account.",
  not_found: "This is no longer available.",
  network: "No connection. Check it and try again.",
  unknown: "That didn't work. Try again.",
};
export function refusal(error: unknown): { code: string; text: string } {
  const m = typeof error === "string" ? error : ((error as { message?: string } | null)?.message ?? "");
  if ((error as { code?: string } | null)?.code === "40P01" || /deadlock detected/i.test(m)) return { code: "try_again", text: WORDS.try_again };
  // whole codes only, longest first: "lesson_past" must not match inside "lesson_in_past"
  const code = Object.keys(WORDS).sort((a, b) => b.length - a.length).find((k) => new RegExp(`(^|[^a-z_])${k}([^a-z_]|$)`).test(m))
    ?? (/fetch|network|timeout/i.test(m) ? "network" : "unknown");
  return { code, text: WORDS[code] };
}
async function run<T>(q: () => Res, parse: (d: unknown) => T): Promise<Done<T>> {
  try {
    const { data, error } = await q();
    if (error) return { ok: false, ...refusal(error) };
    return { ok: true, value: parse(data) };
  } catch (e) { return { ok: false, ...refusal(e) }; }
}
/** Each call names its function and argument keys literally (checked against the database by mobile-stage-compat). */
const call = <T>(q: (k: RpcClient) => Res, parse: (d: unknown) => T, c: RpcClient = client) => run(() => q(c), parse);

// ---------------------------------------------------------------- parsing (anything unexpected is refused, never guessed)
const obj = (x: unknown): Record<string, unknown> => { if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("unexpected answer"); return x as Record<string, unknown>; };
const arr = (x: unknown): unknown[] => { if (!Array.isArray(x)) throw new Error("unexpected answer"); return x; };
const s = (x: unknown): string => { if (typeof x !== "string") throw new Error("unexpected answer"); return x; };
const sn = (x: unknown): string | null => (x == null ? null : s(x));
const n = (x: unknown): number => { const v = typeof x === "string" ? Number(x) : x; if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("unexpected answer"); return v; };
const nn = (x: unknown): number | null => (x == null ? null : n(x));
const strs = (x: unknown): string[] => (x == null ? [] : arr(x).map(s));
const one = (x: unknown) => (Array.isArray(x) ? (x[0] ?? null) : x);
/** USD (the server's numeric) ↔ whole cents (the app's). */
export const toCents = (usdValue: unknown) => Math.round(n(usdValue) * 100);
export const toUsd = (cents: number) => Math.round(cents) / 100;
const STATUSES: AppStatus[] = ["submitted", "changes_requested", "rejected", "approved", "withdrawn"];

export function parseFields(x: unknown): CoachFields {
  const f = obj(x ?? {});
  return { sports: strs(f.sports), levels: strs(f.levels), town_id: sn(f.town_id), bio: (f.bio as string | null) ?? "", whatsapp: (f.whatsapp as string | null) ?? "",
    price_cents: f.price_usd == null ? null : toCents(f.price_usd), declaration: f.declaration === true };
}
export function parseApplication(x: unknown): CoachApplication | null {
  if (x == null) return null;
  const o = obj(one(x));
  const status = s(o.status) as AppStatus;
  if (!STATUSES.includes(status)) throw new Error("unexpected answer");
  return { id: s(o.id), revision: n(o.revision), status, reason: sn(o.reason), fields: parseFields(o.data), updated_at: s(o.updated_at) };
}
export function parseCoachRow(x: unknown): CoachRow | null {
  if (x == null) return null;
  const o = obj(x);
  return { id: s(o.id), sports: strs(o.sports), levels: strs(o.levels), town_id: sn(o.town_id), bio: (o.bio as string | null) ?? "", whatsapp: (o.whatsapp as string | null) ?? "",
    price_cents: o.price_usd == null ? null : toCents(o.price_usd), independent: o.independent_at != null, active: o.active === true, blocked: o.blocked === true };
}
/** A tstzrange as PostgREST returns it: ["2026-12-20 15:00:00+00","2026-12-20 16:00:00+00") */
export function parseRange(r: unknown): { start: string; minutes: number } {
  const m = /^[[(]"?([^",]+)"?,"?([^",)\]]+)"?[)\]]$/.exec(s(r));
  if (!m) throw new Error("unexpected answer");
  const iso = (t: string) => Date.parse(t.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  const a = iso(m[1]), b = iso(m[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) throw new Error("unexpected answer");
  return { start: new Date(a).toISOString(), minutes: Math.round((b - a) / 60000) };
}
const METHODS = ["cash", "transfer", "other"];
function parseParticipant(x: unknown): Participant | null {
  const o = obj(x);
  if (o.status !== "in") return null;   // left or removed: not in the lesson
  const method = o.paid_method == null ? null : METHODS.includes(o.paid_method as string) ? (o.paid_method as PayMethod) : (() => { throw new Error("unexpected answer"); })();
  const c = o.coach_clients == null ? null : obj(o.coach_clients);
  return { id: s(o.id), client_id: s(o.client_id), name: c ? s(c.name) : "Former client", price_cents: toCents(o.price_usd), paid_cents: toCents(o.paid_usd ?? 0),
    method, attended: o.attended == null ? null : o.attended === true };
}
export function parseLesson(x: unknown): Lesson {
  const o = obj(x);
  const { start, minutes } = parseRange(o.during);
  const club = o.clubs == null ? null : obj(o.clubs);
  return {
    id: s(o.id), rev: n(o.rev), kind: o.kind === "group" ? "group" : "individual", sport: s(o.sport), start, minutes, capacity: o.kind === "group" ? nn(o.capacity) : null,
    place_club_id: sn(o.place_club_id), place_name: club ? sn(club.name) : null, place_text: sn(o.place_text), status: o.status === "cancelled" ? "cancelled" : "scheduled",
    participants: arr(o.lesson_participants ?? []).map(parseParticipant).filter((p): p is Participant => p !== null), note: sn(o.note),
  };
}
/** The same columns with participants required (a client's history: lessons they take part in). */
const LESSON_COLS_OF_CLIENT = "id, rev, kind, sport, during, capacity, place_club_id, place_text, status, note, clubs(name), lesson_participants!inner(id, client_id, status, price_usd, paid_usd, paid_method, attended, coach_clients(name))";
const LESSON_COLS = "id, rev, kind, sport, during, capacity, place_club_id, place_text, status, note, clubs(name), lesson_participants(id, client_id, status, price_usd, paid_usd, paid_method, attended, coach_clients(name))";

// ---------------------------------------------------------------- application and the coach's own row
export const readMyApplicationAndCoach = (c?: RpcClient) =>
  call((k) => k.rpc("my_coach_application", {}), (d) => { const o = d == null ? {} : obj(one(d)); return { application: parseApplication(o.application ?? null), coach: parseCoachRow(o.coach ?? null) }; }, c);
export async function readMyApplication(c?: RpcClient): Promise<Done<CoachApplication | null>> {
  const r = await readMyApplicationAndCoach(c);
  return r.ok ? { ok: true, value: r.value.application } : r;
}
/** The workspace is for a coach who may work (0159 coach_can_work: approved independently or at a club, not blocked). */
export async function readMyCoach(db: Db = client): Promise<Done<Coach | null>> {
  const r = await readMyApplicationAndCoach(db);
  if (!r.ok) return r;
  const k = r.value.coach;
  if (!k) return { ok: true, value: null };
  if (k.blocked) return { ok: true, value: { coach_id: k.id, status: "blocked", listed: false } };
  let atClub = false;
  if (!k.independent) {
    const q = await run(() => db.from("coach_clubs").select("status").eq("coach_id", k.id).eq("status", "approved").limit(1), (d) => arr(d ?? []).length > 0);
    atClub = q.ok && q.value;
  }
  if (!k.independent && !atClub) return { ok: true, value: null };
  return { ok: true, value: { coach_id: k.id, status: k.active ? "approved" : "paused", listed: k.active } };
}
export const submitApplication = (a: { id: string | null; revision: number | null }, f: CoachFields, c?: RpcClient) =>
  call((k) => k.rpc("submit_coach_application", { p_id: a.id, p_revision: a.revision, p_data: { sports: f.sports, levels: f.levels, town_id: f.town_id, bio: f.bio.trim(),
    whatsapp: f.whatsapp.trim(), price_usd: f.price_cents == null ? null : toUsd(f.price_cents), declaration: f.declaration } }),
  (d) => { const o = obj(one(d)); return { id: s(o.id), status: s(o.status) as AppStatus, revision: n(o.revision) }; }, c);
export const withdrawApplication = (a: { id: string; revision: number }, c?: RpcClient) => call((k) => k.rpc("withdraw_coach_application", { p_id: a.id, p_revision: a.revision }), () => null, c);
/** An approved coach's own profile (the website's coach page writes the same row). */
export const saveCoachProfile = (coachId: string, f: Pick<CoachFields, "sports" | "levels" | "bio" | "whatsapp" | "price_cents">, db: Db = client) =>
  run(() => db.from("coaches").update({ sports: f.sports, levels: f.levels, bio: f.bio.trim() || null, whatsapp: f.whatsapp.trim() || null,
    price_usd: f.price_cents == null ? null : toUsd(f.price_cents) }).eq("id", coachId).select("id"), (d) => { if (!arr(d).length) throw new Error("not_found"); return null; });
export const setListed = (coachId: string, listed: boolean, db: Db = client) =>
  run(() => db.from("coaches").update({ active: listed }).eq("id", coachId).select("id"), (d) => { if (!arr(d).length) throw new Error("not_found"); return null; });

/** What must still be filled before sending; the server checks again (0159 coach_application_clean). */
export type Missing = "sports" | "levels" | "town" | "whatsapp" | "price" | "bio" | "declaration";
export function missing(f: CoachFields): Missing[] {
  const m: Missing[] = [];
  if (!f.sports.length) m.push("sports");
  if (!f.levels.length) m.push("levels");
  if (!f.town_id) m.push("town");
  // s12 (1fb29326): WhatsApp is optional; when given, digits with the country code
  if (f.whatsapp.trim() && !/^\+?[0-9]{7,15}$/.test(f.whatsapp.replace(/[\s()-]/g, ""))) m.push("whatsapp");
  if (f.price_cents != null && (f.price_cents < 0 || f.price_cents > 100000)) m.push("price");
  if (f.bio.trim().length > 1000) m.push("bio");
  if (!f.declaration) m.push("declaration");
  return m;
}
export const MISSING_TEXT: Record<Missing, string> = {
  sports: "At least one sport", levels: "The levels you coach", town: "Your town", whatsapp: "A valid WhatsApp number (or none)",
  price: "A price between $0 and $1,000", bio: "A description under 1,000 characters", declaration: "The declaration",
};
export const DECLARATION_TEXT = "I confirm the details are true, that I am 18 or older, that I hold the qualifications I list, and that MatchSlot may check them and contact me.";
export const STATUS_TEXT: Record<AppStatus | "none", { label: string; body: string }> = {
  none: { label: "Not sent yet", body: "Fill in the details and send your application." },
  submitted: { label: "In review", body: "MatchSlot is reviewing your application. You'll get a notice when it's decided." },
  changes_requested: { label: "Changes requested", body: "MatchSlot asked for changes. Edit your application and send it again." },
  rejected: { label: "Not approved", body: "MatchSlot couldn't approve this application. You can apply again." },
  approved: { label: "Approved", body: "You're a MatchSlot coach. Your coach workspace is ready." },
  withdrawn: { label: "Withdrawn", body: "You withdrew this application. You can apply again at any time." },
};
export const emptyFields = (): CoachFields => ({ sports: [], levels: [], town_id: null, bio: "", whatsapp: "", price_cents: null, declaration: false });

// ---------------------------------------------------------------- lesson types and qualifications (an approved coach's)
export function offeringProblem(o: Offering): string | null {
  if (!o.sport) return "Choose a sport.";
  if (!Number.isInteger(o.minutes) || o.minutes < 15 || o.minutes > 480) return "Length: 15 minutes to 8 hours.";
  if (!Number.isInteger(o.price_cents) || o.price_cents < 0 || o.price_cents > 100000) return "Price: $0 to $1,000.";
  if (o.kind === "group" && (o.capacity == null || o.capacity < 2 || o.capacity > 50)) return "Group size: 2 to 50.";
  return null;
}
export const readOfferings = (coachId: string, db: Db = client) =>
  run(() => db.from("coach_offerings").select("id, kind, sport, minutes, price_usd, capacity").eq("coach_id", coachId).eq("active", true).order("created_at"),
    (d) => arr(d ?? []).map((x): Offering => { const o = obj(x); return { id: s(o.id), kind: o.kind === "group" ? "group" : "individual", sport: s(o.sport), minutes: n(o.minutes),
      price_cents: toCents(o.price_usd), capacity: o.kind === "group" ? n(o.capacity) : null }; }));
export const saveOffering = (o: Offering, c?: RpcClient) =>
  call((k) => k.rpc("save_coach_offering", { p_id: o.id, p_kind: o.kind, p_sport: o.sport, p_minutes: o.minutes, p_price: toUsd(o.price_cents), p_capacity: o.kind === "group" ? o.capacity : 1 }), (d) => s(one(d)), c);
export const removeOffering = (id: string, c?: RpcClient) => call((k) => k.rpc("remove_coach_offering", { p_id: id }), () => null, c);
export const readQualifications = (coachId: string, db: Db = client) =>
  run(() => db.from("coach_qualifications").select("id, title, issuer, year").eq("coach_id", coachId).order("created_at"),
    (d) => arr(d ?? []).map((x): Qualification => { const o = obj(x); return { id: s(o.id), title: s(o.title), issuer: (o.issuer as string | null) ?? "", year: nn(o.year) }; }));
export const saveQualification = (q: Qualification, c?: RpcClient) =>
  call((k) => k.rpc("save_coach_qualification", { p_id: q.id, p_title: q.title.trim(), p_issuer: q.issuer.trim() || null, p_year: q.year }), (d) => s(one(d)), c);
export const removeQualification = (id: string, c?: RpcClient) => call((k) => k.rpc("remove_coach_qualification", { p_id: id }), () => null, c);
/** The coach's own lesson types, to prefill a new lesson's length and price. */
export async function readApplicationOfferings(): Promise<Done<Offering[]>> {
  const k = await readMyCoach();
  if (!k.ok) return k;
  return k.value ? readOfferings(k.value.coach_id) : { ok: true, value: [] };
}

// ---------------------------------------------------------------- lessons
const dayStartUtc = (d: string) => new Date(Date.parse(`${d}T00:00:00+02:00`) - 3600e3).toISOString();   // Beirut, with an hour's margin (DST)
/** Lessons overlapping [from, to] (club-local dates, inclusive), cancelled ones included (shown as cancelled). */
export const readLessons = (from: string, to: string, db: Db = client) =>
  run(() => db.from("lessons").select(LESSON_COLS).overlaps("during", `[${dayStartUtc(from)},${new Date(Date.parse(dayStartUtc(to)) + 26 * 3600e3).toISOString()})`).order("during"),
    (d) => arr(d ?? []).map(parseLesson));
export const readLesson = (id: string, db: Db = client) =>
  run(() => db.from("lessons").select(LESSON_COLS).eq("id", id), (d) => { const x = arr(d)[0]; if (!x) throw new Error("not_found"); return parseLesson(x); });
export type LessonInput = { kind: LessonKind; sport: string; start: string; minutes: number; capacity: number | null; place_club_id: string | null;
  place_text: string | null; note: string | null; participants: { client_id: string; price_cents: number }[] };
/** One price for everyone in a new lesson (0159 create_lesson p_price). A lost answer cannot create a second lesson: the
 *  server refuses an overlapping one (lessons_no_overlap), and the screen then reads the day again. */
export const createLesson = (l: LessonInput, c?: RpcClient) =>
  call((k) => k.rpc("create_lesson", { p_kind: l.kind, p_sport: l.sport, p_start: l.start, p_minutes: l.minutes, p_capacity: l.kind === "group" ? l.capacity : 1,
    p_place_club: l.place_club_id, p_place_text: l.place_text, p_booking: null, p_clients: l.participants.map((p) => p.client_id),
    p_price: toUsd(l.participants[0]?.price_cents ?? 0), p_note: l.note }), (d) => s(one(d)), c);
export const updateLesson = (id: string, rev: number, l: LessonInput, c?: RpcClient) =>
  call((k) => k.rpc("update_lesson", { p_lesson: id, p_rev: rev, p_start: l.start, p_minutes: l.minutes, p_capacity: l.kind === "group" ? l.capacity : 1,
    p_place_club: l.place_club_id, p_place_text: l.place_text, p_booking: null, p_note: l.note }), (d) => n(one(d)), c);
/** A player leaves an upcoming lesson (as on the website's My lessons): their place ends, the coach is told, and the
 *  time is theirs again (CR-3 frees it). Refused once the lesson is over (lesson_past) or not theirs (not_found). */
export const leaveLesson = (id: string, c?: RpcClient) => call((k) => k.rpc("leave_lesson", { p_lesson: id }), () => null, c);
export const cancelLesson = (id: string, rev: number, reason: string, c?: RpcClient) => call((k) => k.rpc("cancel_lesson", { p_lesson: id, p_rev: rev, p_reason: reason.trim() || null }), () => null, c);
export const addParticipant = (lesson: string, clientId: string, priceCents: number, c?: RpcClient) =>
  call((k) => k.rpc("add_lesson_participant", { p_lesson: lesson, p_client: clientId, p_price: toUsd(priceCents) }), (d) => s(one(d)), c);
export const removeParticipant = (lesson: string, clientId: string, c?: RpcClient) => call((k) => k.rpc("remove_lesson_participant", { p_lesson: lesson, p_client: clientId }), () => null, c);
export const setAttendance = (participantId: string, attended: boolean, c?: RpcClient) => call((k) => k.rpc("set_lesson_attendance", { p_participant: participantId, p_attended: attended }), () => null, c);
export const setPayment = (participantId: string, paidCents: number, method: PayMethod | null, c?: RpcClient) =>
  call((k) => k.rpc("set_lesson_payment", { p_participant: participantId, p_paid: toUsd(paidCents), p_method: paidCents > 0 ? method : null }), () => null, c);

// ---------------------------------------------------------------- clients
type ClientRow = { id: string; name: string; phone: string | null; notes: string | null; profile_id: string | null;
  lesson_participants?: { status: string; price_usd: unknown; paid_usd: unknown; lessons: { during: string; status: string } | null }[] };
function clientOf(r: ClientRow, now = Date.now()): Client {
  let upcoming = 0, unpaid = 0, last: string | null = null;
  for (const p of r.lesson_participants ?? []) {
    if (p.status !== "in" || !p.lessons || p.lessons.status === "cancelled") continue;
    const { start } = parseRange(p.lessons.during);
    if (Date.parse(start) >= now) upcoming += 1; else if (!last || start > last) last = start;
    unpaid += Math.max(0, toCents(p.price_usd) - toCents(p.paid_usd ?? 0));
  }
  return { id: s(r.id), name: s(r.name), phone: sn(r.phone), linked: r.profile_id != null, notes: sn(r.notes), upcoming, unpaid_cents: unpaid, last_lesson: last };
}
const CLIENT_COLS = "id, name, phone, notes, profile_id, lesson_participants(status, price_usd, paid_usd, lessons(during, status))";
export const readClients = (q: string, db: Db = client) =>
  run(() => { let x = db.from("coach_clients").select(CLIENT_COLS).is("archived_at", null); if (q.trim()) x = x.ilike("name", `%${q.trim().replace(/[%_]/g, "")}%`); return x.order("name"); },
    (d) => arr(d ?? []).map((r) => clientOf(r as ClientRow)));
export async function readClient(id: string, db: Db = client): Promise<Done<ClientDetail>> {
  const c = await run(() => db.from("coach_clients").select(CLIENT_COLS).eq("id", id), (d) => { const x = arr(d)[0]; if (!x) throw new Error("not_found"); return clientOf(x as ClientRow); });
  if (!c.ok) return c;
  const h = await run(() => db.from("lessons").select(LESSON_COLS_OF_CLIENT).eq("lesson_participants.client_id", id).order("during", { ascending: false }),
    (d) => arr(d ?? []).map(parseLesson));
  if (!h.ok) return h;
  const history = h.value.map((l) => ({ ...l, mine: l.participants.find((p) => p.client_id === id) })).filter((l): l is Lesson & { mine: Participant } => !!l.mine);
  return { ok: true, value: { ...c.value, history } };
}
export const saveClient = (id: string | null, f: { name: string; phone: string; notes: string }, c?: RpcClient) =>
  call((k) => k.rpc("save_coach_client", { p_id: id, p_name: f.name.trim(), p_phone: f.phone.trim() || null, p_notes: f.notes.trim() || null }), (d) => s(one(d)), c);
export const archiveClient = (id: string, archived: boolean, c?: RpcClient) => call((k) => k.rpc("archive_coach_client", { p_id: id, p_archived: archived }), () => null, c);
/** An 8-character code (7 days) the client enters in their app to see their lessons with this coach. */
export const linkCode = (id: string, c?: RpcClient) => call((k) => k.rpc("coach_client_link_code", { p_id: id }), (d) => s(one(d)), c);
/** s12 (1fb29326): 10 characters (A–Z without I and O, digits 2–9), any case, 72 h. A wrong or expired code is ANSWERED
 *  ({error: "link_invalid"}, so it can be counted), not raised; the coach's name comes back on success. */
export const LINK_CODE = /^[A-HJ-NP-Z2-9]{10}$/;
export const acceptLink = (code: string, c?: RpcClient) => call((k) => k.rpc("accept_coach_client_link", { p_code: code.replace(/\s/g, "").toUpperCase() }), (d): { coach: string } => {
  const o = obj(one(d));
  if (typeof o.error === "string") throw new Error(o.error);
  return { coach: typeof o.coach === "string" ? o.coach : "your coach" };
}, c);

// ---------------------------------------------------------------- money (the server's totals; the chart from the same lessons)
export async function readRevenue(from: string, to: string, db: Db = client): Promise<Done<Revenue>> {
  const t = await call((k) => k.rpc("coach_revenue", { p_from: from, p_to: to }), (d) => { const o = obj(one(d)); return { earned_cents: toCents(o.earned_usd), paid_cents: toCents(o.paid_usd),
    unpaid_cents: toCents(o.unpaid_usd), unpaid_count: n(o.unpaid_count ?? 0), collected_cancelled_cents: toCents(o.collected_cancelled_usd ?? 0), lessons: n(o.lessons) }; }, db);
  if (!t.ok) return t;
  const l = await readLessons(from, to, db);
  if (!l.ok) return l;
  const days = new Map<string, { earned_cents: number; paid_cents: number }>();
  for (const x of l.value) {
    if (x.status !== "scheduled") continue;
    const day = new Date(x.start).toLocaleDateString("en-CA", { timeZone: "Asia/Beirut" });
    if (day < from || day > to) continue;
    const v = days.get(day) ?? { earned_cents: 0, paid_cents: 0 };
    for (const p of x.participants) { v.earned_cents += p.price_cents; v.paid_cents += p.paid_cents; }
    days.set(day, v);
  }
  return { ok: true, value: { ...t.value, by_day: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v })) } };
}

/** The player's own lessons (linked clients only; their own price and payment). */
export const readMyLessons = (c?: RpcClient) => call((k) => k.rpc("my_lessons", {}), (d) => arr(d ?? []).map((x): MyLesson => {
  const o = obj(x);
  const start = s(o.starts_at), end = s(o.ends_at);
  return { id: s(o.lesson_id), start, minutes: Math.round((Date.parse(end) - Date.parse(start)) / 60000), kind: o.kind === "group" ? "group" : "individual", sport: s(o.sport),
    coach_name: s(o.coach_name), coach_id: s(o.coach_id), place: sn(o.place_club) ?? sn(o.place_text), status: o.status === "cancelled" ? "cancelled" : "scheduled",
    price_cents: toCents(o.price_usd), paid_cents: toCents(o.paid_usd ?? 0) };
}), c);

/** A participant still owes: price minus paid (the server's figures). */
export const owed = (p: Pick<Participant, "price_cents" | "paid_cents">) => Math.max(0, p.price_cents - p.paid_cents);
export const usd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;

// ---------------------------------------------------------------- weekly hours and days off
export const readHours = (coachId: string, db: Db = client) =>
  run(() => db.from("availability_rules").select("weekday, start_time, end_time").eq("coach_id", coachId).is("club_id", null).order("weekday"),
    (d) => arr(d ?? []).map((x): HourRule => { const o = obj(x); return { weekday: n(o.weekday), start: s(o.start_time).slice(0, 5), end: s(o.end_time).slice(0, 5) }; }));
export const saveHours = (rules: HourRule[], c?: RpcClient) => call((k) => k.rpc("set_coach_hours", { p_weekly: rules }), () => null, c);
export const setDayOff = (date: string, c?: RpcClient) => call((k) => k.rpc("set_coach_day", { p_date: date, p_available: false, p_start: null, p_end: null }), () => null, c);
export const clearDay = (date: string, c?: RpcClient) => call((k) => k.rpc("set_coach_day", { p_date: date, p_available: null, p_start: null, p_end: null }), () => null, c);
/** Upcoming days off (0159 availability_exceptions, the coach's own, no club): date order. */
export type DayOff = { date: string };
export const readDaysOff = (coachId: string, from: string, db: Db = client) =>
  run(() => db.from("availability_exceptions").select("date, available").eq("coach_id", coachId).is("club_id", null).gte("date", from).order("date"),
    (d) => arr(d ?? []).map((x) => obj(x)).filter((o) => o.available === false).map((o): DayOff => ({ date: s(o.date) })));

/** Several periods a day are allowed; the server refuses overlaps (hours_overlap). Same check here, before sending. */
export function hoursProblem(rules: HourRule[]): string | null {
  for (const r of rules) if (!/^\d\d:\d\d$/.test(r.start) || !/^\d\d:\d\d$/.test(r.end) || r.start >= r.end) return WORDS.bad_hours;
  const byDay = new Map<number, HourRule[]>();
  for (const r of rules) byDay.set(r.weekday, [...(byDay.get(r.weekday) ?? []), r]);
  for (const day of byDay.values()) {
    const sorted = [...day].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < sorted.length; i++) if (sorted[i].start < sorted[i - 1].end) return WORDS.hours_overlap;
  }
  return null;
}

// ---------------------------------------------------------------- lesson chat (s12 0160)
export type ChatMessage = { id: string; seq: number; author_id: string; author_name: string; mine: boolean; from_coach: boolean; body: string; created_at: string };
export type LessonChat = { lesson_id: string; starts_at: string; sport: string; coach_name: string; am_coach: boolean; last_at: string | null; last_body: string | null; unread: number; open: boolean };
export const chatMessages = (lesson: string, after = 0, c?: RpcClient) =>
  call((k) => k.rpc("lesson_chat_messages", { p_lesson: lesson, p_after: after, p_limit: 100 }), (d) => arr(d ?? []).map((x): ChatMessage => {
    const o = obj(x);
    return { id: s(o.id), seq: n(o.seq), author_id: s(o.author_id), author_name: (o.author_name as string | null) ?? "Former member", mine: o.mine === true, from_coach: o.from_coach === true, body: s(o.body), created_at: s(o.created_at) };
  }), c);
export const chatSend = (lesson: string, body: string, c?: RpcClient) => call((k) => k.rpc("lesson_chat_send", { p_lesson: lesson, p_body: body.trim() }), (d) => s(one(d)), c);
export const chatRead = (lesson: string, seq: number, c?: RpcClient) => call((k) => k.rpc("lesson_chat_read", { p_lesson: lesson, p_seq: seq }), () => null, c);
export const myLessonChats = (c?: RpcClient) => call((k) => k.rpc("my_lesson_chats", {}), (d) => arr(d ?? []).map((x): LessonChat => {
  const o = obj(x);
  return { lesson_id: s(o.lesson_id), starts_at: s(o.starts_at), sport: s(o.sport), coach_name: (o.coach_name as string | null) ?? "Coach", am_coach: o.am_coach === true,
    last_at: sn(o.last_at), last_body: sn(o.last_body), unread: n(o.unread ?? 0), open: o.open === true };
}), c);
export const lessonChatUnread = (c?: RpcClient) => call((k) => k.rpc("lesson_chat_unread", {}), (d) => n(one(d) ?? 0), c);
export const lessonPhotoVersions = (lesson: string, c?: RpcClient) =>
  call((k) => k.rpc("lesson_photo_versions", { p_lesson: lesson }), (d) => new Map(arr(d ?? []).map((x) => { const o = obj(x); return [s(o.profile_id), n(o.version)] as const; })), c);
export const CHAT_MAX = 1000;
export const lessonChatKey = (lesson: string) => ["lesson-chat", lesson] as const;
export const lessonChatsKey = ["lesson-chats"] as const;
export const lessonUnreadKey = ["lesson-chat-unread"] as const;

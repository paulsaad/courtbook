/**
 * Independent coaching: the app's side of the contract with Main (Aux, 18 Dec; "Aux coaching plan §7.7"). Every rule is
 * the server's: the phone offers, the server decides (who may, overlaps, capacity, stale edits), and every refusal comes
 * back in plain words. Money is in whole US cents, computed by the server; nothing is charged online.
 *
 * RPCs (security definer; each refuses another coach's rows):
 *   my_coach_application() → application | null          save_coach_application(p_id, p_revision, p_request, p_fields)
 *   submit_coach_application(p_id, p_revision)            withdraw_coach_application(p_id)
 *   my_coach() → { coach_id, status, listed } | null      set_coach_listed(p_listed)
 *   coach_lessons(p_from, p_to) → lessons                 create_lesson(p_request, p_lesson, p_confirm_outside)
 *   update_lesson(p_lesson, p_rev, p_fields, p_confirm_outside)   cancel_lesson(p_lesson, p_rev, p_reason)
 *   set_attendance(p_lesson, p_client, p_attended)        set_lesson_payment(p_lesson, p_client, p_paid_cents, p_method)
 *   coach_clients(p_q) → clients                          coach_client(p_client) → client with history
 *   save_client(p_client, p_name, p_phone, p_notes)       coach_revenue(p_from, p_to) → totals by day
 *   coach_hours() / set_coach_hours(p_rules)              add_coach_exception(p_date, p_available, p_start, p_end, p_note)
 *   my_lessons() → the player's own lessons (own payment state only)
 * Refusal codes (raise exception '<code>'): lesson_overlap, capacity_exceeded, past_start, outside_hours (only when
 * p_confirm_outside is false), stale_revision, not_coach, not_found, invalid_offering, declaration_required,
 * application_incomplete, client_has_lessons.
 */
import { supabase } from "../supabase";

export type RpcClient = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
const client: RpcClient = supabase as unknown as RpcClient;
export type Done<T = null> = { ok: true; value: T } | { ok: false; code: string; text: string };

export type AppStatus = "draft" | "submitted" | "changes_requested" | "rejected" | "approved" | "withdrawn";
export type LessonKind = "individual" | "group";
export type Offering = { kind: LessonKind; sport: string; minutes: number; price_cents: number; capacity: number | null };
export type Qualification = { title: string; issuer: string; year: number | null };
export type ContactVia = "whatsapp" | "phone";
export type CoachFields = {
  display_name: string; bio: string; sports: string[]; levels: string[]; town_id: string | null; areas: string;
  qualifications: Qualification[]; offerings: Offering[]; phone: string; contact_via: ContactVia; declaration: boolean;
};
export type CoachApplication = { id: string; revision: number; status: AppStatus; reason: string | null; fields: CoachFields; updated_at: string };
export type Coach = { coach_id: string; status: "approved" | "paused" | "blocked"; listed: boolean };

export type Participant = { client_id: string; name: string; price_cents: number; paid_cents: number; method: PayMethod | null; attended: boolean | null };
export type PayMethod = "cash" | "transfer" | "other";
export type Lesson = {
  id: string; rev: number; kind: LessonKind; sport: string; start: string; minutes: number; capacity: number | null;
  place_club_id: string | null; place_name: string | null; place_text: string | null; status: "scheduled" | "cancelled";
  participants: Participant[]; note: string | null;
};
export type Client = { id: string; name: string; phone: string | null; linked: boolean; notes: string | null; upcoming: number; unpaid_cents: number; last_lesson: string | null };
export type ClientDetail = Client & { history: (Lesson & { mine: Participant })[] };
export type Revenue = { earned_cents: number; paid_cents: number; unpaid_cents: number; lessons: number; by_day: { day: string; earned_cents: number; paid_cents: number }[] };
export type MyLesson = { id: string; start: string; minutes: number; kind: LessonKind; sport: string; coach_name: string; coach_id: string; place: string | null;
  status: "scheduled" | "cancelled"; price_cents: number; paid_cents: number };

/** Refusals in the coach's words; never the database's text. */
export const WORDS: Record<string, string> = {
  lesson_overlap: "This time overlaps another of your lessons. Choose another time.",
  capacity_exceeded: "The group is full. Raise the group size or remove someone first.",
  past_start: "A lesson can't start in the past.",
  outside_hours: "This is outside your weekly hours or on a day off.",
  stale_revision: "This lesson changed since you opened it. It has been reloaded; check it and try again.",
  not_coach: "Only an approved coach can do this.",
  not_found: "This is no longer available.",
  invalid_offering: "Check the lesson types: a sport, a length, a price, and a group size for group lessons.",
  declaration_required: "Tick the declaration to send your application.",
  application_incomplete: "Some required details are missing.",
  client_has_lessons: "This client has upcoming lessons. Cancel or move them first.",
  network: "No connection. Check it and try again.",
  unknown: "That didn't work. Try again.",
};
export function refusal(error: unknown): { code: string; text: string } {
  const m = typeof error === "string" ? error : ((error as { message?: string } | null)?.message ?? "");
  const code = Object.keys(WORDS).find((k) => m.includes(k)) ?? (/fetch|network|timeout/i.test(m) ? "network" : "unknown");
  return { code, text: WORDS[code] };
}
async function call<T>(fn: string, args: Record<string, unknown>, parse: (d: unknown) => T, c: RpcClient = client): Promise<Done<T>> {
  try {
    const { data, error } = await c.rpc(fn, args);
    if (error) return { ok: false, ...refusal(error) };
    return { ok: true, value: parse(data) };
  } catch (e) { return { ok: false, ...refusal(e) }; }
}

// ---------------------------------------------------------------- parsing (anything unexpected is refused, never guessed)
const obj = (x: unknown): Record<string, unknown> => { if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("unexpected answer"); return x as Record<string, unknown>; };
const arr = (x: unknown): unknown[] => { if (!Array.isArray(x)) throw new Error("unexpected answer"); return x; };
const s = (x: unknown): string => { if (typeof x !== "string") throw new Error("unexpected answer"); return x; };
const sn = (x: unknown): string | null => (x == null ? null : s(x));
const n = (x: unknown): number => { const v = typeof x === "string" ? Number(x) : x; if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("unexpected answer"); return v; };
const nn = (x: unknown): number | null => (x == null ? null : n(x));
const STATUSES: AppStatus[] = ["draft", "submitted", "changes_requested", "rejected", "approved", "withdrawn"];

export function parseFields(x: unknown): CoachFields {
  const f = obj(x ?? {});
  return {
    display_name: (f.display_name as string) ?? "", bio: (f.bio as string) ?? "",
    sports: Array.isArray(f.sports) ? f.sports.map(s) : [], levels: Array.isArray(f.levels) ? f.levels.map(s) : [],
    town_id: sn(f.town_id), areas: (f.areas as string) ?? "",
    qualifications: Array.isArray(f.qualifications) ? f.qualifications.map((q) => { const o = obj(q); return { title: s(o.title), issuer: (o.issuer as string) ?? "", year: nn(o.year) }; }) : [],
    offerings: Array.isArray(f.offerings) ? f.offerings.map(parseOffering) : [],
    phone: (f.phone as string) ?? "", contact_via: f.contact_via === "phone" ? "phone" : "whatsapp", declaration: f.declaration === true,
  };
}
export function parseOffering(x: unknown): Offering {
  const o = obj(x);
  const kind = o.kind === "group" ? "group" : o.kind === "individual" ? "individual" : (() => { throw new Error("unexpected answer"); })();
  return { kind, sport: s(o.sport), minutes: n(o.minutes), price_cents: n(o.price_cents), capacity: nn(o.capacity) };
}
export function parseApplication(x: unknown): CoachApplication | null {
  if (x == null) return null;
  const o = obj(Array.isArray(x) ? (x[0] ?? null) : x);
  const status = s(o.status) as AppStatus;
  if (!STATUSES.includes(status)) throw new Error("unexpected answer");
  return { id: s(o.id), revision: n(o.revision), status, reason: sn(o.reason), fields: parseFields(o.fields), updated_at: s(o.updated_at) };
}
function parseParticipant(x: unknown): Participant {
  const o = obj(x);
  const method = o.method == null ? null : (["cash", "transfer", "other"].includes(o.method as string) ? (o.method as PayMethod) : (() => { throw new Error("unexpected answer"); })());
  return { client_id: s(o.client_id), name: s(o.name), price_cents: n(o.price_cents), paid_cents: n(o.paid_cents ?? 0), method, attended: o.attended == null ? null : o.attended === true };
}
export function parseLesson(x: unknown): Lesson {
  const o = obj(x);
  return {
    id: s(o.id), rev: n(o.rev), kind: o.kind === "group" ? "group" : "individual", sport: s(o.sport), start: s(o.start), minutes: n(o.minutes), capacity: nn(o.capacity),
    place_club_id: sn(o.place_club_id), place_name: sn(o.place_name), place_text: sn(o.place_text), status: o.status === "cancelled" ? "cancelled" : "scheduled",
    participants: arr(o.participants ?? []).map(parseParticipant), note: sn(o.note),
  };
}
function parseClient(x: unknown): Client {
  const o = obj(x);
  return { id: s(o.id), name: s(o.name), phone: sn(o.phone), linked: o.linked === true, notes: sn(o.notes), upcoming: n(o.upcoming ?? 0), unpaid_cents: n(o.unpaid_cents ?? 0), last_lesson: sn(o.last_lesson) };
}

// ---------------------------------------------------------------- application
export const readMyApplication = (c?: RpcClient) => call("my_coach_application", {}, parseApplication, c);
export const readMyCoach = (c?: RpcClient) => call("my_coach", {}, (d) => { if (d == null) return null; const o = obj(Array.isArray(d) ? (d[0] ?? null) : d); return { coach_id: s(o.coach_id), status: s(o.status) as Coach["status"], listed: o.listed === true }; }, c);
export function newRequestId(): string {
  // a fresh id per attempt, so a retried first save is recognised by the server, never doubled
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => { const r = (Math.random() * 16) | 0; return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16); });
}
export const saveApplication = (a: { id: string | null; revision: number | null; request: string }, f: CoachFields, c?: RpcClient) =>
  call("save_coach_application", { p_id: a.id, p_revision: a.revision, p_request: a.request, p_fields: f }, (d) => { const o = obj(Array.isArray(d) ? d[0] : d); return { id: s(o.id), revision: n(o.revision) }; }, c);
export const submitApplication = (a: { id: string; revision: number }, c?: RpcClient) => call("submit_coach_application", { p_id: a.id, p_revision: a.revision }, () => null, c);
export const withdrawApplication = (id: string, c?: RpcClient) => call("withdraw_coach_application", { p_id: id }, () => null, c);
export const setListed = (listed: boolean, c?: RpcClient) => call("set_coach_listed", { p_listed: listed }, () => null, c);

/** What must still be filled before sending; the server checks again. */
export type Missing = "name" | "sports" | "levels" | "town" | "offerings" | "phone" | "declaration";
export function missing(f: CoachFields): Missing[] {
  const m: Missing[] = [];
  if (!f.display_name.trim()) m.push("name");
  if (!f.sports.length) m.push("sports");
  if (!f.levels.length) m.push("levels");
  if (!f.town_id && !f.areas.trim()) m.push("town");
  if (!f.offerings.length || f.offerings.some((o) => offeringProblem(o) !== null)) m.push("offerings");
  if (!/^\+?[0-9 ]{7,20}$/.test(f.phone.trim())) m.push("phone");
  if (!f.declaration) m.push("declaration");
  return m;
}
export const MISSING_TEXT: Record<Missing, string> = {
  name: "Your name as players will see it", sports: "At least one sport", levels: "The levels you coach", town: "Your town or the areas you work in",
  offerings: "At least one lesson type with its length and price", phone: "A contact phone number", declaration: "The declaration",
};
export function offeringProblem(o: Offering): string | null {
  if (!o.sport) return "Choose a sport.";
  if (!Number.isInteger(o.minutes) || o.minutes < 30 || o.minutes > 240) return "Length: 30 to 240 minutes.";
  if (!Number.isInteger(o.price_cents) || o.price_cents < 0 || o.price_cents > 100000) return "Price: 0 to $1,000.";
  if (o.kind === "group" && (o.capacity == null || o.capacity < 2 || o.capacity > 30)) return "Group size: 2 to 30.";
  return null;
}
export const DECLARATION_TEXT = "I confirm the details are true, that I am 18 or older, that I hold the qualifications I list, and that MatchSlot may check them and contact me.";
export const STATUS_TEXT: Record<AppStatus, { label: string; body: string }> = {
  draft: { label: "Not sent yet", body: "Finish the details and send your application." },
  submitted: { label: "In review", body: "MatchSlot is reviewing your application. You'll get a notice when it's decided." },
  changes_requested: { label: "Changes requested", body: "MatchSlot asked for changes. Edit your application and send it again." },
  rejected: { label: "Not approved", body: "MatchSlot couldn't approve this application." },
  approved: { label: "Approved", body: "You're a MatchSlot coach. Your coach workspace is ready." },
  withdrawn: { label: "Withdrawn", body: "You withdrew this application. You can start again at any time." },
};
export const emptyFields = (): CoachFields => ({ display_name: "", bio: "", sports: [], levels: [], town_id: null, areas: "", qualifications: [], offerings: [], phone: "", contact_via: "whatsapp", declaration: false });

// ---------------------------------------------------------------- lessons, clients, money
export const readLessons = (from: string, to: string, c?: RpcClient) => call("coach_lessons", { p_from: from, p_to: to }, (d) => arr(d ?? []).map(parseLesson), c);
export type LessonInput = { kind: LessonKind; sport: string; start: string; minutes: number; capacity: number | null; place_club_id: string | null;
  place_text: string | null; note: string | null; participants: { client_id: string; price_cents: number }[] };
export const createLesson = (request: string, l: LessonInput, confirmOutside: boolean, c?: RpcClient) =>
  call("create_lesson", { p_request: request, p_lesson: l, p_confirm_outside: confirmOutside }, (d) => s(obj(Array.isArray(d) ? d[0] : d).id), c);
export const updateLesson = (id: string, rev: number, l: LessonInput, confirmOutside: boolean, c?: RpcClient) =>
  call("update_lesson", { p_lesson: id, p_rev: rev, p_fields: l, p_confirm_outside: confirmOutside }, (d) => n(obj(Array.isArray(d) ? d[0] : d).rev), c);
export const cancelLesson = (id: string, rev: number, reason: string, c?: RpcClient) => call("cancel_lesson", { p_lesson: id, p_rev: rev, p_reason: reason || null }, () => null, c);
export const setAttendance = (lesson: string, clientId: string, attended: boolean, c?: RpcClient) => call("set_attendance", { p_lesson: lesson, p_client: clientId, p_attended: attended }, () => null, c);
export const setPayment = (lesson: string, clientId: string, paidCents: number, method: PayMethod | null, c?: RpcClient) =>
  call("set_lesson_payment", { p_lesson: lesson, p_client: clientId, p_paid_cents: paidCents, p_method: method }, () => null, c);
export const readClients = (q: string, c?: RpcClient) => call("coach_clients", { p_q: q.trim() || null }, (d) => arr(d ?? []).map(parseClient), c);
export const readClient = (id: string, c?: RpcClient) => call("coach_client", { p_client: id }, (d) => {
  const o = obj(Array.isArray(d) ? d[0] : d);
  return { ...parseClient(o), history: arr(o.history ?? []).map((h) => { const l = parseLesson(h); const mine = parseParticipant(obj(h).mine); return { ...l, mine }; }) } as ClientDetail;
}, c);
export const saveClient = (id: string | null, f: { name: string; phone: string; notes: string }, c?: RpcClient) =>
  call("save_client", { p_client: id, p_name: f.name.trim(), p_phone: f.phone.trim() || null, p_notes: f.notes.trim() || null }, (d) => s(obj(Array.isArray(d) ? d[0] : d).id), c);
export const readRevenue = (from: string, to: string, c?: RpcClient) => call("coach_revenue", { p_from: from, p_to: to }, (d) => {
  const o = obj(Array.isArray(d) ? d[0] : d);
  return { earned_cents: n(o.earned_cents), paid_cents: n(o.paid_cents), unpaid_cents: n(o.unpaid_cents), lessons: n(o.lessons),
    by_day: arr(o.by_day ?? []).map((x) => { const b = obj(x); return { day: s(b.day), earned_cents: n(b.earned_cents), paid_cents: n(b.paid_cents) }; }) } as Revenue;
}, c);
export const readMyLessons = (c?: RpcClient) => call("my_lessons", {}, (d) => arr(d ?? []).map((x) => {
  const o = obj(x);
  return { id: s(o.id), start: s(o.start), minutes: n(o.minutes), kind: o.kind === "group" ? "group" : "individual", sport: s(o.sport), coach_name: s(o.coach_name),
    coach_id: s(o.coach_id), place: sn(o.place), status: o.status === "cancelled" ? "cancelled" : "scheduled", price_cents: n(o.price_cents), paid_cents: n(o.paid_cents ?? 0) } as MyLesson;
}), c);

/** A participant still owes: price minus paid (the server's figures). */
export const owed = (p: Pick<Participant, "price_cents" | "paid_cents">) => Math.max(0, p.price_cents - p.paid_cents);
export const usd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;

// ---------------------------------------------------------------- one lesson, weekly hours, days off, profile edits
export const readLesson = (id: string, c?: RpcClient) => call("coach_lesson", { p_lesson: id }, (d) => parseLesson(Array.isArray(d) ? d[0] : d), c);
export type HourRule = { weekday: number; start: string; end: string };   // weekday 0 = Monday … 6 = Sunday (availability_rules)
export const readHours = (c?: RpcClient) => call("coach_hours", {}, (d) => arr(d ?? []).map((x) => { const o = obj(x); return { weekday: n(o.weekday), start: s(o.start), end: s(o.end) } as HourRule; }), c);
export const saveHours = (rules: HourRule[], c?: RpcClient) => call("set_coach_hours", { p_rules: rules }, () => null, c);
export const addDayOff = (date: string, note: string, c?: RpcClient) =>
  call("add_coach_exception", { p_date: date, p_available: false, p_start: null, p_end: null, p_note: note.trim() || null }, () => null, c);
/** An approved coach's own profile edits (prices, bio, areas, contact); the server decides what needs a new review. */
export const saveProfile = (f: CoachFields, c?: RpcClient) => call("save_coach_profile", { p_fields: f }, (d) => (d == null ? "saved" : (obj(Array.isArray(d) ? d[0] : d).result as string) ?? "saved"), c);
/** The coach's own lesson types (from the approved application), to prefill a new lesson's length and price. */
export async function readApplicationOfferings(c?: RpcClient): Promise<Done<Offering[]>> {
  const r = await readMyApplication(c);
  return r.ok ? { ok: true, value: r.value?.fields.offerings ?? [] } : r;
}

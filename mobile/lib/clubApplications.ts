import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { isMissingFunction } from "./missingFunction";

/**
 * Self-service club registration (16 Dec). ONE backend, agreed with Main: migration 0150 (#511), the same functions the
 * website and MatchSlot's admin use. An application is only a request: nothing here grants club access. Club mode is
 * opened only from the server's own membership list, which approval fills on the server. The phone never decides a status.
 */
export type ApplicationStatus = "draft" | "submitted" | "changes_requested" | "rejected" | "approved" | "withdrawn";
export type Relationship = "owner" | "co_owner" | "authorized_manager";
export type VerificationMethod = "registration_number" | "official_page_code" | "club_phone_callback" | "other";
export type ClubApplication = {
  id: string; status: ApplicationStatus; revision: number;
  kind: "new_club" | "claim"; target_club_slug: string | null;
  club_name: string | null; sports: string[]; description: string | null; country: string;
  town_id: string | null; town_name: string | null; address: string | null; lat: number | null; lng: number | null;
  phone: string | null; email: string | null; website: string | null; social: string | null;
  applicant_name: string | null; applicant_phone: string | null; relationship: Relationship | null;
  verification_method: VerificationMethod | null; evidence: string | null; verification_code: string | null;
  declared: boolean;
  decision_reason: string | null; club_slug: string | null; possible_duplicate: boolean;
  created_at: string; submitted_at: string | null; decided_at: string | null;
  editable: boolean; missing: MissingField[];
};
export type MissingField = "country" | "club_name" | "sports" | "address" | "phone" | "map_point" | "applicant_name" | "applicant_phone"
  | "relationship" | "verification_method" | "evidence" | "declaration";
export type ApplicationFields = Partial<{
  kind: "new_club" | "claim"; target_club_slug: string; club_name: string; sports: string[]; description: string;
  town_id: string | null; address: string; lat: number | null; lng: number | null; phone: string; email: string; website: string; social: string;
  applicant_name: string; applicant_phone: string; relationship: Relationship; verification_method: VerificationMethod; evidence: string;
  declaration: boolean;
}>;

/** The client the calls go through: the app's supabase by default, a test's own signed-in client otherwise. Every call
 *  names its function and keys literally on the client object, so the stage-compatibility checker reads each one. */
export type RpcClient = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
const defaultRpc: RpcClient = supabase as unknown as RpcClient;
type TownNames = (ids: string[]) => Promise<Map<string, string>>;
const defaultTowns: TownNames = async (ids) => {
  if (!ids.length) return new Map();
  const { data } = await supabase.from("towns").select("id, name_en").in("id", ids);
  return new Map(((data ?? []) as { id: string; name_en: string }[]).map((t) => [t.id, t.name_en]));
};

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
/** 0150's my_club_application row as the app's application (missing is a comma list on the server). */
export function fromServer(x: Record<string, unknown>, towns: Map<string, string> = new Map()): ClubApplication {
  const status = x.status as ApplicationStatus;
  const missing = typeof x.missing === "string" && x.missing ? (x.missing.split(",").map((m) => m.trim()) as MissingField[]) : [];
  const str = (k: string) => (typeof x[k] === "string" && x[k] !== "" ? (x[k] as string) : null);
  return {
    id: x.id as string, status, revision: Number(x.revision ?? 0), kind: x.kind === "claim" ? "claim" : "new_club", target_club_slug: str("target_club_slug"),
    club_name: str("club_name"), sports: Array.isArray(x.sports) ? (x.sports as string[]) : [], description: str("description"), country: str("country") ?? "LB",
    town_id: str("town_id"), town_name: str("town_id") ? towns.get(x.town_id as string) ?? null : null, address: str("address"), lat: num(x.lat), lng: num(x.lng),
    phone: str("phone"), email: str("email"), website: str("website"), social: str("social"),
    applicant_name: str("applicant_name"), applicant_phone: str("applicant_phone"), relationship: str("relationship") as Relationship | null,
    verification_method: str("verification_method") as VerificationMethod | null, evidence: str("evidence"), verification_code: str("verification_code"),
    declared: !!x.declaration_at,
    decision_reason: status === "approved" || status === "rejected" || status === "changes_requested" ? str("decision_reason") : null,
    club_slug: str("club_slug"), possible_duplicate: !!x.possible_duplicate,
    created_at: x.created_at as string, submitted_at: str("submitted_at"), decided_at: str("decided_at"),
    editable: status === "draft" || status === "changes_requested", missing,
  };
}

/** "unavailable": the server has no registration yet (0151 not applied): the app says so instead of failing. */
export type ApplicationsRead = { kind: "ok"; value: ClubApplication[] } | { kind: "unavailable" };

export async function readMyApplications(c: RpcClient = defaultRpc, towns: TownNames = defaultTowns): Promise<ApplicationsRead> {
  const { data, error } = await c.rpc("my_club_applications", {});
  if (error) { if (isMissingFunction(error)) return { kind: "unavailable" }; throw error; }
  // the list is a summary; each application's own fields come from my_club_application (the 10 most recent)
  const ids = ((Array.isArray(data) ? data : []) as { id: string }[]).slice(0, 10).map((r) => r.id);
  const full = await Promise.all(ids.map(async (id) => {
    const r = await c.rpc("my_club_application", { p_id: id });
    if (r.error) throw r.error;
    return r.data as Record<string, unknown> | null;
  }));
  const rows = full.filter((x): x is Record<string, unknown> => !!x);
  const names = await towns([...new Set(rows.map((r) => r.town_id).filter((t): t is string => typeof t === "string"))]).catch(() => new Map<string, string>());
  return { kind: "ok", value: rows.map((r) => fromServer(r, names)) };
}

export const applicationKeys = { mine: (userId: string) => ["club-applications", userId] as const };

export function useMyApplications(userId: string | null) {
  return useQuery({ queryKey: applicationKeys.mine(userId ?? ""), enabled: !!userId, staleTime: 30_000, queryFn: () => readMyApplications() });
}

export function newRequestId(): string {
  // RFC 4122 v4 from Math.random is enough for an idempotency key scoped to one account
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 0x3) | 0x8).toString(16); });
}

export class ApplicationError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

// 0150's refusals, in words. Longer names first (application_incomplete before incomplete).
const WORDS: Record<string, string> = {
  not_authenticated: "Please sign in again.",
  account_restricted: "This account can't register a club right now (it is suspended or being closed). Contact MatchSlot support.",
  account_deletion_requested: "This account is being closed, so it can't register a club.",
  too_many_open_applications: "You already have 3 applications in progress. Finish or withdraw one first.",
  too_many_applications_today: "You've started many applications today. Please try again tomorrow.",
  application_already_open: "You already have an application in progress for this club. Continue that one.",
  stale_revision: "This application was changed on another device. It has been reloaded: check it and try again.",
  revision_required: "This screen is out of date. Go back, open the application again and retry.",
  not_editable: "This application can't be changed any more.",
  not_found: "This application wasn't found.",
  application_incomplete: "Some required details are missing.",
  bad_value: "One of the details isn't valid. Check the phone numbers, e-mail, website (https://) and map point.",
  bad_sport: "One of the sports isn't offered any more. Choose again.",
  country_not_available: "MatchSlot isn't open for clubs in this country yet.",
  club_not_found: "That club wasn't found. Choose it again.",
  club_has_owner: "This club already has an owner on MatchSlot. Ask the owner to add you to the team.",
  age_not_confirmed: "Confirm you are 18 or over (Profile) before registering a club.",
  email_not_confirmed: "Confirm your e-mail address first, then try again.",
};

export function applicationError(error: unknown): ApplicationError {
  const msg = (error as { message?: string } | null)?.message ?? "";
  // 42501: signed out (anon has no grant on these functions)
  const code = (error as { code?: string } | null)?.code === "42501" ? "not_authenticated" : Object.keys(WORDS).find((k) => msg === k || msg.startsWith(k + ":") || msg.startsWith(k + " ")) ?? "unknown";
  return new ApplicationError(code, WORDS[code] ?? "Couldn't save. Check your connection and try again.");
}

function check<T>({ data, error }: { data: unknown; error: unknown }): T {
  if (error) {
    if (isMissingFunction(error)) throw new ApplicationError("unavailable", "Club registration isn't available yet. Please try again later.");
    throw applicationError(error);
  }
  return data as T;
}
type Saved = { id: string; status: ApplicationStatus; revision: number; missing: string | null };

/**
 * Save the whole form: 0150 saves by step (1 the club, 2 where and contact, 3 ownership), so the three steps are sent
 * in order. The first save carries the request id: a retry after a lost answer continues the same draft. Each step
 * carries the revision the phone last saw, for the edit check agreed with Main (ignored until 0150 adds it).
 */
export async function saveApplication(c: RpcClient, a: { id: string | null; revision: number | null; request: string }, f: ApplicationFields): Promise<Saved> {
  const rev = (r: number | null) => (r === null ? {} : { revision: r });
  const claim = f.kind === "claim";
  // literal names: release/requirements.json lists every function the app calls, read from the literal rpc names in the source
  const step1 = { kind: claim ? "claim" : "new_club", ...(claim ? { target_club_slug: f.target_club_slug } : { club_name: f.club_name ?? "" }),
    sports: f.sports ?? [], description: f.description ?? "", ...(a.id ? rev(a.revision) : { request_id: a.request }) };
  let s1: Saved;
  try {
    s1 = check<Saved>(await c.rpc("club_application_save", { p_id: a.id, p_step: 1, p_data: step1 }));
  } catch (e) {
    // two first saves with one request id at the same moment (double tap, retry): 0150 answers the loser
    // application_already_open; once the winner has committed, the same call finds the draft by its request id
    if (a.id || !(e instanceof ApplicationError) || e.code !== "application_already_open") throw e;
    s1 = check<Saved>(await c.rpc("club_application_save", { p_id: null, p_step: 1, p_data: step1 }));
  }
  const s2 = check<Saved>(await c.rpc("club_application_save", { p_id: s1.id, p_step: 2, p_data: {
    town_id: f.town_id ?? "", address: f.address ?? "", lat: f.lat ?? "", lng: f.lng ?? "", phone: f.phone ?? "", email: f.email ?? "",
    website: f.website ?? "", social: f.social ?? "", ...rev(s1.revision) } }));
  return check<Saved>(await c.rpc("club_application_save", { p_id: s2.id, p_step: 3, p_data: {
    applicant_name: f.applicant_name ?? "", applicant_phone: f.applicant_phone ?? "", relationship: f.relationship ?? "",
    verification_method: f.verification_method ?? "", evidence: f.evidence ?? "", declaration: f.declaration === true, ...rev(s2.revision) } }));
}
export async function submitApplication(c: RpcClient, a: { id: string; revision: number }) {
  return check<{ status: ApplicationStatus; revision: number; replayed: boolean }>(await c.rpc("club_application_submit", { p_id: a.id, p_revision: a.revision }));
}
export async function withdrawApplication(c: RpcClient, id: string) {
  return check<string>(await c.rpc("club_application_withdraw", { p_id: id }));
}

/** Mutations re-read the applications; a refusal because the application changed elsewhere re-reads it too. */
export function useApplicationMutations(userId: string | null) {
  const qc = useQueryClient();
  const settle = async () => { if (userId) await qc.invalidateQueries({ queryKey: applicationKeys.mine(userId) }); };
  const onError = (e: unknown) => { if (e instanceof ApplicationError && e.code === "stale_revision") void settle(); };
  return {
    save: useMutation({ mutationFn: (v: { a: { id: string | null; revision: number | null; request: string }; fields: ApplicationFields }) => saveApplication(defaultRpc, v.a, v.fields), onSuccess: settle, onError }),
    submit: useMutation({ mutationFn: (a: { id: string; revision: number }) => submitApplication(defaultRpc, a), onSuccess: settle, onError }),
    withdraw: useMutation({ mutationFn: (id: string) => withdrawApplication(defaultRpc, id), onSuccess: settle, onError }),
  };
}

export const STATUS_TEXT: Record<ApplicationStatus, { label: string; body: string }> = {
  draft: { label: "Draft", body: "Not sent yet. Complete it and send it for review." },
  submitted: { label: "In review", body: "MatchSlot is checking your application and confirms it independently, for example by calling the club's public number." },
  changes_requested: { label: "Changes requested", body: "MatchSlot asked for changes. Update the application and send it again." },
  rejected: { label: "Not approved", body: "This application wasn't approved. MatchSlot's reason is shown below." },
  approved: { label: "Approved", body: "Your club is created and you are its owner. Set it up, then publish it." },
  withdrawn: { label: "Withdrawn", body: "You withdrew this application." },
};
/** Review 16 Dec: an authorised manager is never made owner (0150 R5): the owner MatchSlot verified is. */
export const APPROVED_AS_MANAGER = "Approved. The owner MatchSlot verified owns the club, and you are its manager: you can set it up, and the owner publishes it.";   // the website's words (src/lib/clubApply.ts)
export function statusBody(a: { status: ApplicationStatus; relationship: Relationship | null }): string {
  return a.status === "approved" && a.relationship === "authorized_manager" ? APPROVED_AS_MANAGER : STATUS_TEXT[a.status].body;
}

export const MISSING_TEXT: Record<MissingField, string> = {
  country: "Country", club_name: "Club name", sports: "Sports", address: "Town or address", phone: "Club phone",
  map_point: "A map point in Lebanon", applicant_name: "Your name", applicant_phone: "Your phone", relationship: "Your role at the club",
  verification_method: "How MatchSlot can confirm the club", evidence: "The details for that check",
  declaration: "Your declaration",
};
export const RELATIONSHIP_TEXT: Record<Relationship, string> = { owner: "I own the club", co_owner: "I'm a co-owner", authorized_manager: "The owner authorised me" };
export const METHOD_TEXT: Record<VerificationMethod, { label: string; evidence: string }> = {
  registration_number: { label: "Registration or licence number", evidence: "Commercial registration or municipal licence number" },
  official_page_code: { label: "A code on the club's page", evidence: "Link to the club's official page (Instagram, Facebook or website)" },
  club_phone_callback: { label: "Call the club's public number", evidence: "Where the club's public number is listed (for example Google Maps)" },
  other: { label: "Another way", evidence: "How MatchSlot can confirm the club" },
};

/** The form's values from a saved application (also after a reload from the server). */
/** Paul (16 Dec): the declaration, version v1 in the database (club_applications.declaration_version); the same words as the
 *  website (src/lib/clubApply.ts DECLARATION_TEXT). Change all three together. */
export const DECLARATION_TEXT =
  "I confirm that I am authorised to act on behalf of this club, and that the information in this application is accurate. I understand that MatchSlot verifies it independently.";

/** A change to any detail withdraws the declaration: it covers the details as declared (the server clears it too). */
export function withEdit(f: ApplicationFields, change: Partial<ApplicationFields>): ApplicationFields {
  return "declaration" in change && Object.keys(change).length === 1 ? { ...f, ...change } : { ...f, ...change, declaration: false };
}

export function fieldsFrom(a: ClubApplication | null): ApplicationFields {
  if (!a) return { kind: "new_club", sports: [] };
  return {
    kind: a.kind, ...(a.target_club_slug ? { target_club_slug: a.target_club_slug } : {}), club_name: a.club_name ?? "", sports: a.sports,
    description: a.description ?? "", town_id: a.town_id, address: a.address ?? "", lat: a.lat, lng: a.lng, phone: a.phone ?? "", email: a.email ?? "",
    website: a.website ?? "", social: a.social ?? "", applicant_name: a.applicant_name ?? "", applicant_phone: a.applicant_phone ?? "",
    ...(a.relationship ? { relationship: a.relationship } : {}), ...(a.verification_method ? { verification_method: a.verification_method } : {}), evidence: a.evidence ?? "",
    declaration: a.declared,
  };
}

/** Clubs that can be claimed (0150: real, in service, without an owner), filtered on the phone by name. */
export type ClaimableClub = { slug: string; name: string; town: string | null };
export async function searchClubsToClaim(q: string, c: RpcClient = defaultRpc): Promise<ClaimableClub[]> {
  const term = q.trim().toLowerCase();
  if (term.length < 2) return [];
  const list = check<ClaimableClub[]>(await c.rpc("claimable_clubs", {}));
  return (list ?? []).filter((c) => c.name.toLowerCase().includes(term)).slice(0, 8);
}

/**
 * 17 Dec (acceptance, Main's 0154): the application a Bell notice (kind club_application) is about. The database writes
 * the decision and its notice in one transaction, so the notice's created_at equals the application's decided_at (a few
 * seconds' tolerance for clock rounding; the closest one wins). Approved with a club → its workspace; otherwise the
 * application. No decided application at that time → null (the list is shown).
 */
export function decisionTarget(list: readonly ClubApplication[], decided: string | undefined, toleranceMs = 5_000):
  { kind: "workspace"; club: string } | { kind: "application"; id: string } | null {
  const t = decided ? Date.parse(decided) : NaN;
  if (!Number.isFinite(t)) return null;
  let best: ClubApplication | null = null, gap = Infinity;
  for (const a of list) {
    if (!a.decided_at) continue;
    const d = Math.abs(Date.parse(a.decided_at) - t);
    if (d <= toleranceMs && d < gap) { best = a; gap = d; }
  }
  if (!best) return null;
  return best.status === "approved" && best.club_slug ? { kind: "workspace", club: best.club_slug } : { kind: "application", id: best.id };
}

/** Towns whose English or Arabic name contains the typed text (case and accents ignored). */
export function matchTowns<T extends { name_en: string; name_ar?: string | null }>(towns: readonly T[], q: string): T[] {
  const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const want = norm(q);
  return want ? towns.filter((t) => norm(t.name_en).includes(want) || (t.name_ar ?? "").includes(q.trim())) : [...towns];
}

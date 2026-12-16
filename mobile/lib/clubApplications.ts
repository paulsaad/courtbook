import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { isMissingFunction } from "./missingFunction";

/**
 * Self-service club registration (16 Dec, shared contract with Main: supabase/drafts/0151_club_applications.sql).
 * An application is only a request: nothing here grants club access. Club mode is opened only from the server's own
 * membership list (my_club_memberships), which approval fills on the server. The phone never decides a status.
 */
export type ApplicationStatus = "draft" | "submitted" | "changes_requested" | "rejected" | "approved" | "withdrawn";
export type ApplicantRole = "owner" | "manager_authorized";
export type ClubApplication = {
  id: string; status: ApplicationStatus; version: number;
  club_name: string | null; sports: string[]; town_id: string | null;
  town: { name_en: string; name_ar: string | null; district_code: string } | null;
  address: string | null; lat: number | null; lng: number | null;
  contact_phone: string | null; contact_email: string | null;
  kind: "new_club" | "claim_existing"; target_club_id: string | null; target_club_name: string | null;
  applicant_role: ApplicantRole | null; owner_name: string | null; owner_phone: string | null;
  verification_ref: string | null; public_reference: string | null; declared: boolean;
  courts_count: number | null; note: string | null; review_note: string | null; resubmit_allowed: boolean;
  club_id: string | null; club_slug: string | null;
  created_at: string; updated_at: string; submitted_at: string | null; decided_at: string | null;
  editable: boolean; missing: MissingField[];
};
export type MissingField = "club_name" | "sports" | "town" | "address" | "contact_phone" | "applicant_role" | "verification" | "owner_details" | "declaration";
export type ApplicationFields = Partial<{
  club_name: string; sports: string[]; town_id: string | null; address: string; lat: number | null; lng: number | null;
  contact_phone: string; contact_email: string; applicant_role: ApplicantRole; owner_name: string; owner_phone: string;
  verification_ref: string; public_reference: string; declared: boolean; kind: "new_club" | "claim_existing"; target_club_id: string;
  courts_count: number | null; note: string;
}>;

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const defaultRpc: Rpc = (fn, args) => supabase.rpc(fn, args);

/** "unavailable": the server has no registration yet (0151 not applied): the app says so instead of failing. */
export type ApplicationsRead = { kind: "ok"; value: ClubApplication[] } | { kind: "unavailable" };

export async function readMyApplications(rpc: Rpc = defaultRpc): Promise<ApplicationsRead> {
  const { data, error } = await rpc("my_club_applications");
  if (error) { if (isMissingFunction(error)) return { kind: "unavailable" }; throw error; }
  return { kind: "ok", value: (Array.isArray(data) ? data : []) as ClubApplication[] };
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

const WORDS: Record<string, string> = {
  not_authenticated: "Please sign in again.",
  account_closing: "This account is being closed, so it can't register a club.",
  too_many_open: "You already have 3 applications in progress. Finish or withdraw one first.",
  changed_elsewhere: "This application was changed on another device. It has been reloaded: check it and try again.",
  not_editable: "This application can't be changed any more.",
  not_found: "This application wasn't found.",
  incomplete: "Some required details are missing.",
  bad_value: "One of the details isn't valid. Check the phone number, e-mail and map point.",
  bad_sport: "One of the sports isn't offered any more. Choose again.",
  bad_town: "Choose the town again.",
  bad_field: "Something went wrong. Update the app and try again.",
  suspended: "This account is suspended, so it can't register a club. Contact MatchSlot support.",
  age_not_confirmed: "Confirm you are 18 or over (Profile) before registering a club.",
  email_not_confirmed: "Confirm your e-mail address first, then try again.",
  club_has_owner: "This club already has an owner on MatchSlot. Ask the owner to add you to the team.",
  bad_target: "That club wasn't found. Choose it again.",
};

export function applicationError(error: unknown): ApplicationError {
  const msg = (error as { message?: string } | null)?.message ?? "";
  // 42501: signed out (anon has no grant on these functions)
  const code = (error as { code?: string } | null)?.code === "42501" ? "not_authenticated" : Object.keys(WORDS).find((k) => msg === k || msg.includes(k)) ?? "unknown";
  return new ApplicationError(code, WORDS[code] ?? "Couldn't save. Check your connection and try again.");
}

function answer({ data, error }: { data: unknown; error: unknown }): ClubApplication {
  if (error) {
    if (isMissingFunction(error)) throw new ApplicationError("unavailable", "Club registration isn't available yet. Please try again later.");
    throw applicationError(error);
  }
  return data as ClubApplication;
}

// literal names: release/requirements.json lists every function the app calls, read from `rpc("…"` in the source
export async function saveApplication(rpc: Rpc, a: { id: string | null; version: number | null; request: string }, fields: ApplicationFields) {
  return answer(await rpc("save_club_application", { p_id: a.id, p_version: a.version, p_request: a.request, p_fields: fields }));
}
export async function submitApplication(rpc: Rpc, a: { id: string; version: number }) {
  return answer(await rpc("submit_club_application", { p_id: a.id, p_version: a.version }));
}
export async function withdrawApplication(rpc: Rpc, id: string) {
  return answer(await rpc("withdraw_club_application", { p_id: id }));
}

/** Mutations keep the list fresh; a refusal because the row changed elsewhere reloads it. */
export function useApplicationMutations(userId: string | null) {
  const qc = useQueryClient();
  const settle = (a?: ClubApplication) => {
    if (!userId) return;
    if (a) qc.setQueryData<ApplicationsRead>(applicationKeys.mine(userId), (old) =>
      old?.kind === "ok" ? { kind: "ok", value: [a, ...old.value.filter((x) => x.id !== a.id)] } : old);
    void qc.invalidateQueries({ queryKey: applicationKeys.mine(userId) });
  };
  const onError = (e: unknown) => { if (e instanceof ApplicationError && e.code === "changed_elsewhere") settle(); };
  return {
    save: useMutation({ mutationFn: (v: { a: { id: string | null; version: number | null; request: string }; fields: ApplicationFields }) => saveApplication(defaultRpc, v.a, v.fields), onSuccess: settle, onError }),
    submit: useMutation({ mutationFn: (a: { id: string; version: number }) => submitApplication(defaultRpc, a), onSuccess: settle, onError }),
    withdraw: useMutation({ mutationFn: (id: string) => withdrawApplication(defaultRpc, id), onSuccess: settle, onError }),
  };
}

export const STATUS_TEXT: Record<ApplicationStatus, { label: string; body: string }> = {
  draft: { label: "Draft", body: "Not sent yet. Complete it and send it for review." },
  submitted: { label: "In review", body: "MatchSlot is checking your application. We may call the number you gave." },
  changes_requested: { label: "Changes requested", body: "MatchSlot asked for changes. Update the application and send it again." },
  rejected: { label: "Not approved", body: "This application wasn't approved." },
  approved: { label: "Approved", body: "Your club is created. Set it up, then ask MatchSlot to publish it." },
  withdrawn: { label: "Withdrawn", body: "You withdrew this application." },
};

export const MISSING_TEXT: Record<MissingField, string> = {
  club_name: "Club name", sports: "Sports", town: "Town", address: "Address", contact_phone: "Contact phone",
  applicant_role: "Your role at the club", verification: "A registration or licence number, or where MatchSlot can find the club",
  owner_details: "The owner's name and phone", declaration: "Your declaration",
};

/** The form's values from a saved application (also after a reload from the server). */
export function fieldsFrom(a: ClubApplication | null): ApplicationFields {
  if (!a) return { sports: [], declared: false, kind: "new_club" };
  return {
    club_name: a.club_name ?? "", sports: a.sports, town_id: a.town_id, address: a.address ?? "", lat: a.lat, lng: a.lng,
    contact_phone: a.contact_phone ?? "", contact_email: a.contact_email ?? "", applicant_role: a.applicant_role ?? undefined,
    owner_name: a.owner_name ?? "", owner_phone: a.owner_phone ?? "", verification_ref: a.verification_ref ?? "",
    public_reference: a.public_reference ?? "", declared: a.declared, courts_count: a.courts_count, note: a.note ?? "",
    kind: a.kind, ...(a.target_club_id ? { target_club_id: a.target_club_id } : {}),
  };
}

/** Active clubs whose name matches, for "My club is already on MatchSlot". Ownership is confirmed by MatchSlot, never here. */
export type ClaimableClub = { id: string; name: string; town: string | null };
export async function searchClubsToClaim(q: string): Promise<ClaimableClub[]> {
  const term = q.trim().replace(/[%_,()]/g, " ").trim();
  if (term.length < 2) return [];
  const { data, error } = await supabase.from("clubs").select("id, name, towns(name_en)").eq("active", true).ilike("name", `%${term}%`).order("name").limit(8);
  if (error) throw error;
  type Row = { id: string; name: string; towns: { name_en: string } | { name_en: string }[] | null };
  return ((data ?? []) as Row[]).map((c) => ({ id: c.id, name: c.name, town: (Array.isArray(c.towns) ? c.towns[0]?.name_en : c.towns?.name_en) ?? null }));
}

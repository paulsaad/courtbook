/**
 * Club applications (0150; Paul's brief 16 Dec, WS2–WS5): the words and the small rules the website shares between the
 * applicant's three steps, their status page and MatchSlot's review. The database decides everything that matters
 * (who may read, submit or decide; duplicates; completeness): these only help the person fill the form in.
 */

export type ApplicationStatus = "draft" | "submitted" | "changes_requested" | "approved" | "rejected" | "withdrawn";
export type Relationship = "owner" | "co_owner" | "authorized_manager";
export type VerificationMethod = "registration_number" | "official_page_code" | "club_phone_callback" | "other";

/** Countries the form offers (club_countries; Lebanon only for the pilot). */
export const COUNTRY_NAME: Record<string, string> = { LB: "Lebanon" };

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  draft: "Draft",
  submitted: "Under review",
  changes_requested: "Changes requested",
  approved: "Approved",
  rejected: "Not approved",
  withdrawn: "Withdrawn",
};

export const STATUS_TEXT: Record<ApplicationStatus, string> = {
  draft: "Not sent yet. Finish the three steps and send it to MatchSlot.",
  submitted: "MatchSlot is checking your application. You'll see the answer here.",
  changes_requested: "MatchSlot asked for a change. Edit the application and send it again.",
  approved: "Approved. You are the club's owner: set it up and publish it when it's ready.",
  rejected: "MatchSlot did not approve this application.",
  withdrawn: "You withdrew this application.",
};
/** Review 16 Dec: an authorised manager is never made owner. MatchSlot names the verified owner, who publishes. */
export const APPROVED_MANAGER_TEXT =
  "Approved. The owner MatchSlot verified owns the club, and you are its manager: you can set it up, and the owner publishes it.";
export function statusText(status: ApplicationStatus, relationship?: string | null): string {
  return status === "approved" && relationship === "authorized_manager" ? APPROVED_MANAGER_TEXT : STATUS_TEXT[status];
}

export const RELATIONSHIP_LABEL: Record<Relationship, string> = {
  owner: "I own the club",
  co_owner: "I am one of the owners",
  authorized_manager: "I manage it with the owner's agreement",
};

/** How MatchSlot can check that the applicant really represents the club. No paperwork is required; one method is. */
export const VERIFICATION: { value: VerificationMethod; label: string; help: string }[] = [
  { value: "official_page_code", label: "Code on the club's official page",
    help: "Post the code below in the bio or a story of the club's Instagram or Facebook page, and give us the page." },
  { value: "club_phone_callback", label: "Call to the club's public number",
    help: "MatchSlot calls the club's number listed publicly (Google Maps, social media) and asks for you." },
  { value: "registration_number", label: "Commercial registration number",
    help: "The club's registration number, and the name it is registered under." },
  { value: "other", label: "Something else",
    help: "Explain how MatchSlot can check that you represent the club." },
];

export const STEPS = [
  { n: 1, title: "Club details" },
  { n: 2, title: "Location and contact" },
  { n: 3, title: "Ownership" },
] as const;

/** The database's error codes, in words for the applicant and for MatchSlot. Unknown codes fall back to a generic line. */
const ERRORS: Record<string, string> = {
  not_authenticated: "Please sign in again.",
  account_restricted: "Your account can't submit club applications right now. Contact MatchSlot.",
  account_deletion_requested: "Your account is being closed, so it can't apply for a club.",
  too_many_open_applications: "You already have three applications open. Finish or withdraw one first.",
  too_many_applications_today: "You've started many applications today. Please try again tomorrow.",
  application_already_open: "You already have an open application for a club with this name.",
  country_not_available: "MatchSlot is not available for clubs in that country yet.",
  bad_sport: "Choose the sports from the list.",
  bad_value: "Something in this step isn't valid. Check the highlighted fields.",
  club_not_found: "We couldn't find that club on MatchSlot.",
  club_has_owner: "That club already has an owner on MatchSlot. Contact MatchSlot if you think this is wrong.",
  not_found: "This application isn't available.",
  not_editable: "This application can't be changed any more.",
  stale_revision: "This application changed in the meantime. Reload the page.",
  application_incomplete: "Some required information is missing.",
  forbidden: "You don't have access to this.",
  reason_required: "Choose a reason (or write one); the applicant sees it.",
  verification_required: "Say how you verified the ownership.",
  self_approval: "You can't decide your own application. Another admin must.",
  already_decided: "This application has already been decided.",
  duplicate_club: "A club with this name already exists. Reject the application or ask for changes (the applicant can claim the existing club).",
  applicant_restricted: "The applicant's account is restricted or being closed.",
  // review 16 Dec (R3-R5): who may apply or own a club
  revision_required: "This page is out of date. Reload it and try again.",
  age_not_confirmed: "Confirm that you are 18 or over in your profile first.",
  email_not_confirmed: "Confirm your e-mail address first: sign out and sign in again with the code we e-mail you.",
  applicant_age_not_confirmed: "The applicant has not confirmed being 18 or over.",
  applicant_email_not_confirmed: "The applicant has not confirmed their e-mail address.",
  owner_required: "The applicant is an authorised manager: name the club's verified owner (their MatchSlot e-mail).",
  owner_mismatch: "The owner must be someone other than the applicant (an authorised manager joins as manager).",
  self_assignment: "You can't make yourself the owner.",
  owner_not_found: "No MatchSlot account with that e-mail.",
  owner_restricted: "The owner's account is restricted or being closed.",
  owner_age_not_confirmed: "The owner has not confirmed being 18 or over.",
  owner_email_not_confirmed: "The owner has not confirmed their e-mail address.",
};
/** The ownership hand-over (0151) still asks for a reason of this length; club application decisions no longer do. */
export const REASON_MIN = 10;
/** 0154 (Paul, 17 Dec): ready reasons, one tap each; a note is optional. The applicant reads the sentence. */
export const REJECT_REASONS = [
  "We could not verify that you represent this club.",
  "This club is already on MatchSlot.",
  "This is not a sports club MatchSlot can list.",
  "We could not reach you or the club.",
];
export const CHANGE_REASONS = [
  "Please correct the club's location (town or address).",
  "Please correct the club's public phone number.",
  "Please add details so we can verify that you represent the club.",
  "Please correct the club's name or sports.",
];
/** How MatchSlot verified the ownership (required to approve; recorded with the approval). */
export const VERIFIED_BY = [
  { value: "club_phone_callback", label: "Called the club's public number" },
  { value: "official_page_code", label: "Code seen on the club's official page" },
  { value: "registration_number", label: "Registration number checked" },
  { value: "in_person", label: "Met in person" },
  { value: "other", label: "Other" },
] as const;
/** The text sent with a decision: the chosen ready reason and/or the note. For an approval with no note, a sentence naming
 *  the verification (so the record reads well before and after 0154; 0154 also records the method on its own). */
export function decisionText(decision: "approve" | "reject" | "request_changes", preset: string, note: string, verifiedBy: string): string {
  const parts = [preset.trim(), note.trim()].filter(Boolean);
  if (parts.length) return parts.join(" ");
  if (decision === "approve") return `Ownership verified: ${VERIFIED_BY.find((v) => v.value === verifiedBy)?.label ?? verifiedBy}.`;
  return "";
}
/** Paul (16 Dec), version v1 in the database (club_applications.declaration_version). Change both together. */
export const DECLARATION_TEXT =
  "I confirm that I am authorised to act on behalf of this club, and that the information in this application is accurate. I understand that MatchSlot verifies it independently.";

export function applyError(err: { message?: string | null; details?: string | null } | null | undefined): string {
  const code = (err?.message ?? "").trim();
  return ERRORS[code] ?? "Something went wrong. Please try again.";
}

const FIELD_LABEL: Record<string, string> = {
  country: "Country", club_name: "Club name", sports: "Sports", address: "Address or town", phone: "Club phone",
  map_point: "Map point (outside the country)", applicant_name: "Your full name", applicant_phone: "Your phone",
  relationship: "Your relationship to the club", verification_method: "How we can verify", evidence: "Verification details",
  declaration: "The declaration",
};
/** "address, phone" (the database's list) in words */
export function missingLabels(missing: string | null | undefined): string[] {
  return (missing ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((k) => FIELD_LABEL[k] ?? k);
}
/** Which of the three steps each missing item belongs to, so the form can send the person there */
export function stepOf(item: string): 1 | 2 | 3 {
  if (["country", "club_name", "sports"].includes(item)) return 1;
  if (["address", "phone", "map_point"].includes(item)) return 2;
  return 3;
}

export const PHONE_RE = /^\+?[0-9][0-9 ()-]{5,24}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Client-side checks for one step, matching the database's constraints (the database checks again). */
export function stepProblems(step: 1 | 2 | 3, v: Record<string, unknown>): Record<string, string> {
  const p: Record<string, string> = {};
  const s = (k: string) => String(v[k] ?? "").trim();
  if (step === 1) {
    if (v.kind !== "claim" && (s("club_name").length < 2 || s("club_name").length > 80)) p.club_name = "2 to 80 characters";
    if (v.kind === "claim" && !s("target_club_slug")) p.target_club_slug = "Choose the club";
    if (!Array.isArray(v.sports) || v.sports.length === 0) p.sports = "Choose at least one sport";
    if (s("description").length > 600) p.description = "At most 600 characters";
  } else if (step === 2) {
    if (v.kind !== "claim" && !s("address") && !s("town_id")) p.address = v.town_missing ? "Write the town (and street, if you like)" : "Choose the town, or write the address";
    if (s("address").length > 200) p.address = "At most 200 characters";
    if (v.kind !== "claim" && !s("phone")) p.phone = "The club's phone number";
    if (s("phone") && !PHONE_RE.test(s("phone"))) p.phone = "A phone number, e.g. +961 3 123 456";
    if (s("email") && !EMAIL_RE.test(s("email"))) p.email = "An email address";
    if (s("website") && !/^https:\/\//i.test(s("website"))) p.website = "Starts with https://";
    const lat = s("lat"), lng = s("lng");
    if ((lat === "") !== (lng === "")) p.lat = "Give both latitude and longitude, or neither";
    if (lat && !(Number(lat) >= 33 && Number(lat) <= 35)) p.lat = "Latitude in Lebanon is between 33 and 35";
    if (lng && !(Number(lng) >= 35 && Number(lng) <= 37)) p.lng = "Longitude in Lebanon is between 35 and 37";
  } else {
    if (s("applicant_name").length < 2) p.applicant_name = "Your full name";
    if (!PHONE_RE.test(s("applicant_phone"))) p.applicant_phone = "A phone number MatchSlot can call";
    if (!["owner", "co_owner", "authorized_manager"].includes(s("relationship"))) p.relationship = "Choose one";
    // 0154 (Paul, 17 Dec): how MatchSlot can verify, and the details, are optional; MatchSlot verifies independently
    if (s("verification_method") && !VERIFICATION.some((m) => m.value === s("verification_method"))) p.verification_method = "Choose one";
    if (s("evidence").length > 600) p.evidence = "At most 600 characters";
    if (v.declaration !== true) p.declaration = "Confirm the declaration to continue";
  }
  return p;
}

/** The part of the form each step sends (club_application_save's p_data) */
export function stepData(step: 1 | 2 | 3, v: Record<string, unknown>): Record<string, unknown> {
  const pick = (ks: string[]) => Object.fromEntries(ks.map((k) => [k, typeof v[k] === "string" ? (v[k] as string).trim() : v[k] ?? ""]));
  if (step === 1) return pick(["kind", "target_club_slug", "country", "club_name", "sports", "description"]);
  if (step === 2) return pick(["town_id", "address", "lat", "lng", "phone", "email", "website", "social"]);
  // Paul (16 Dec): the declaration travels with every step-3 save (the database clears it when it is not given)
  return { ...pick(["applicant_name", "applicant_phone", "relationship", "verification_method", "evidence"]), declaration: v.declaration === true };
}

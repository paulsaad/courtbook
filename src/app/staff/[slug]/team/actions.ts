"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type TeamState = { ok?: string; error?: string; link?: string } | null;

// the database's refusals, in words (draft 0140); anything else is "couldn't", never a guess
const SAY: Record<string, string> = {
  forbidden: "Your responsibility at this club doesn't allow that.",
  bad_role: "Choose manager or reception.",
  too_many_invitations: "This club already has 20 open invitations. Revoke some first.",
  invitation_invalid: "This invitation can no longer be used (expired, revoked or already used).",
  not_found: "That invitation or person is no longer there.",
  last_owner: "The club must keep an owner who can run it. Ownership moves only by a transfer.",
  account_closing: "That account is being closed.",
  already_member: "That account already works at this club.",
};
const said = (e: { message?: string } | null) => {
  const code = Object.keys(SAY).find((k) => e?.message?.includes(k));
  return code ? SAY[code] : "Couldn't do that. Nothing was changed. Try again.";
};
const where = (slug: string) => revalidatePath(`/staff/${slug}/team`);

/** A single-use invitation link. The token is shown ONCE (only its hash is stored) and travels in the link's #fragment,
 *  which browsers never send to a server, so it does not end up in logs or referrers. */
export async function invite(_p: TeamState, form: FormData): Promise<TeamState> {
  const slug = String(form.get("slug")), club = String(form.get("club")), role = String(form.get("role")), note = String(form.get("note") ?? "").trim();
  if (!note) return { error: "Write who it is for (a first name is enough), so you can recognise them when they accept." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_club_invitation", { p_club: club, p_role: role, p_note: note.slice(0, 80) });
  if (error || typeof data !== "string") return { error: said(error) };
  const h = await headers();
  const origin = process.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  where(slug);
  return { ok: "Invitation made. Send this link to them yourself; it works once, for 72 hours.", link: `${origin}/club-invite#${data}` };
}

export async function decide(_p: TeamState, form: FormData): Promise<TeamState> {
  const slug = String(form.get("slug")), id = String(form.get("id")), what = String(form.get("what"));
  const supabase = await createClient();
  const { error } = what === "revoke"
    ? await supabase.rpc("revoke_club_invitation", { p_invitation: id })
    : await supabase.rpc("confirm_club_invitation", { p_invitation: id, p_confirm: what === "confirm" });
  if (error) return { error: said(error) };
  where(slug);
  return { ok: what === "confirm" ? "Confirmed: they can open the club's workspace now." : what === "refuse" ? "Refused: that account has no access." : "Revoked." };
}

export async function changeMember(_p: TeamState, form: FormData): Promise<TeamState> {
  const slug = String(form.get("slug")), club = String(form.get("club")), who = String(form.get("who")), what = String(form.get("what"));
  const supabase = await createClient();
  const { error } = what === "remove"
    ? await supabase.rpc("club_remove_member", { p_club: club, p_subject: who })
    : await supabase.rpc("club_set_role", { p_club: club, p_subject: who, p_role: what });
  if (error) return { error: said(error) };
  where(slug);
  return { ok: what === "remove" ? "Removed: their access ended now." : "Responsibility changed." };
}

/** The invitee's side: the account that accepts is the one bound to the invitation; access waits for confirmation. */
export async function acceptInvite(token: string): Promise<TeamState> {
  if (!/^[0-9a-f]{64}$/.test(token)) return { error: SAY.invitation_invalid };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in first, with the account you will use at the club." };
  const { error } = await supabase.rpc("accept_club_invitation", { p_token: token });
  if (error) return { error: said(error) };
  return { ok: "Accepted. The club will confirm it is you; then the club's workspace opens from your profile (Staff)." };
}

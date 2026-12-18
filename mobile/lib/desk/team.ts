import { installedVariant } from "../appIdentity";
import { API_ORIGIN } from "../apiOrigins";

/**
 * Team helpers (Main's draft 0140), shared by the team screen and the invitee's "join a club" screen.
 *
 * An invitation token is 64 hex characters, shown once. The link carries it in the #fragment — the website's format
 * (/club-invite#<token>) — which a browser never sends to a server, so it stays out of logs and referrers. The app
 * builds the link for the website of its own variant (lib/apiOrigins.ts), never from configuration.
 */
export const TOKEN = /^[0-9a-f]{64}$/;

export function inviteLink(token: string, variant = installedVariant): string {
  return `${API_ORIGIN[variant ?? "production"]}/club-invite#${token}`;
}

/** The token from what the invitee pasted: the whole link, or the code alone. Anything else → null. */
export function tokenFrom(text: string): string | null {
  const t = text.trim();
  const m = /club-invite#([0-9a-f]{64})\s*$/i.exec(t) ?? /^([0-9a-f]{64})$/i.exec(t);
  return m ? m[1].toLowerCase() : null;
}

/** The database's refusals in words (the website's list, team/actions.ts); anything else is "couldn't", never a guess. */
const SAY: Record<string, string> = {
  forbidden: "Your responsibility at this club doesn't allow that.",
  bad_role: "Choose manager or receptionist.",
  too_many_invitations: "This club already has 20 open invitations. Revoke some first.",
  invitation_invalid: "This invitation can no longer be used (expired, revoked or already used).",
  not_found: "That invitation or person is no longer there.",
  last_owner: "The club must keep an owner who can run it. Ownership moves only by a transfer.",
  account_closing: "That account is being closed.",
  already_member: "That account already works at this club.",
  not_authenticated: "Sign in first, with the account you will use at the club.",
};
export function teamSays(message: string): string {
  const code = Object.keys(SAY).find((k) => message.includes(k));
  if (code) return SAY[code];
  if (message === "unavailable") return "Not available on this server yet. Nothing was changed.";
  return "Couldn't do that. Nothing was changed. Try again.";
}

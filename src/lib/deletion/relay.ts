import "server-only";

/**
 * Apple's private e-mail relay (26 Dec, Paul: "Apple-compliant account deletion, including private-relay email
 * delivery"). A person who signs in with Apple and hides their e-mail has an address at Apple's relay
 * (@privaterelay.appleid.com, and since 2025 @private.icloud.com). Apple forwards a message only when its sender is
 * REGISTERED in Apple Developer → Certificates, IDs & Profiles → Services → Sign in with Apple for Email Communication
 * (an e-mail address, or its domain) and the message passes SPF or DKIM for that source; otherwise it bounces.
 *
 * A deletion code that bounces strands the person: no code arrives, and each try counts toward the hourly limit. So,
 * until the owner has registered the sender and confirmed it, the code is not sent to a relay address at all: the
 * route answers `relay_not_ready` before anything is stored, and the app offers the Apple confirmation (iOS) instead.
 *
 * APPLE_RELAY_SENDERS: comma-separated sender addresses the owner registered with Apple AND confirmed by one real
 * delivery to a relay address (the runbook's step R3). Only an exact (case-insensitive) match with the address the
 * deletion e-mail is sent from counts; a domain entry ("@matchslot.app") covers that domain's addresses. Nothing else
 * turns this on.
 */
const RELAY_DOMAINS = ["privaterelay.appleid.com", "private.icloud.com"];

export function isAppleRelay(email: string | null | undefined): boolean {
  const at = (email ?? "").trim().toLowerCase().lastIndexOf("@");
  if (at < 1) return false;
  const domain = (email as string).trim().toLowerCase().slice(at + 1);
  return RELAY_DOMAINS.includes(domain);
}

/** True when `from` (the address the deletion e-mail is sent from) is a confirmed Apple relay source. */
export function relaySenderReady(from: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const f = (from ?? "").trim().toLowerCase();
  if (!f.includes("@")) return false;
  const entries = (env.APPLE_RELAY_SENDERS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return entries.some((e) => (e.startsWith("@") ? f.endsWith(e) && f.indexOf("@") === f.length - e.length : e === f));
}

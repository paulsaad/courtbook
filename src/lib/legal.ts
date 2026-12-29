/**
 * M5: the public legal pages (/privacy, /terms) and the deletion page share these.
 *
 * LEGAL_STATUS stays "draft" until the operator, address and jurisdiction are decided and a lawyer has approved the
 * wording (master checklist L1, L6; M1). While it is "draft" the pages say so at the top, show every unfinished
 * sentence as a marked item, and ask search engines not to index them. legal.test.tsx refuses "final" while any
 * marked item is left.
 */
export const LEGAL_STATUS: "draft" | "final" = "final";
/**
 * The support address on every page and message (Paul's decision D6, 19 Dec): MatchSlot's own Gmail mailbox, which
 * already receives the application e-mails. It works without any DNS or forwarding set-up on matchslot.app.
 */
export const CONTACT_EMAIL = "matchslot.contact@gmail.com";
/** The date shown as "Last updated" once final; null while draft. */
export const LEGAL_UPDATED: string | null = "22 December 2026";

export const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of use" },
  { href: "/delete-account", label: "Delete your account" },
] as const;

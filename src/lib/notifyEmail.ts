/**
 * The email for one pending notification (used by /api/notify/email).
 *
 * Chat privacy (H4, Paul's decision of 26 Nov): a chat notice's email never carries chat text. For kind
 * "match_message" the subject and text are fixed here and the stored body is not read at all, whatever it holds or
 * however it is formatted (an old excerpt, a row written before or after migration 0102, or a rollback of it). The
 * player reads the message in the game itself. Other kinds keep their stored text, as before.
 */
import { EMAIL_AR, noticeText, type Lang } from "./i18n/serverText";

export type PendingNotice = { id: string; email: string; name: string | null; body: string; kind: string; match_id: string | null };

export const CHAT_EMAIL_SUBJECT = "MatchSlot: New message in your game";
export const CHAT_EMAIL_LINE = "There is a new message in one of your games. Open the game to read it.";

const FOOTER = 'To stop these emails, turn off "Email me about my matches" in your profile.';

export function emailFor(n: PendingNotice, site: string, lang: Lang | null = null): { subject: string; text: string } {
  const link = `${site}${n.match_id ? `/matches/${encodeURIComponent(n.match_id)}` : "/notifications"}`;
  // Arabic only when the person chose it and this server offers it (the caller decides; draft 0169, serverText.ts)
  if (lang === "ar") {
    if (n.kind === "match_message") return { subject: EMAIL_AR.chatSubject, text: `${EMAIL_AR.chatLine}\n\n${EMAIL_AR.open} ${link}\n\n${EMAIL_AR.footer}` };
    const body = noticeText(n.body, "ar");
    return { subject: `${EMAIL_AR.subjectPrefix}${body.slice(0, 60)}`, text: `${body}\n\n${EMAIL_AR.open} ${link}\n\n${EMAIL_AR.footer}` };
  }
  if (n.kind === "match_message") {
    return { subject: CHAT_EMAIL_SUBJECT, text: `${CHAT_EMAIL_LINE}\n\nOpen: ${link}\n\n${FOOTER}` };
  }
  return { subject: `MatchSlot: ${n.body.slice(0, 60)}`, text: `${n.body}\n\nOpen: ${link}\n\n${FOOTER}` };
}

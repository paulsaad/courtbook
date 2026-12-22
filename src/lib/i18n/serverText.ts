/**
 * Texts the server sends outside the website and the app (H2, 22 Dec): the six fixed push texts and notice e-mails,
 * in the language the person chose (draft 0169: profiles.language, set only by the person).
 *
 * English unless ALL of: Arabic is offered on this server (NEXT_PUBLIC_LOCALES names "ar"), the person chose Arabic,
 * and the text has an Arabic version. A failed or missing language lookup leaves English: sending never waits for, or
 * fails because of, the language. The database keeps English (one source); translation happens only at delivery.
 */
import { enabledLocales } from "./config";
import { makeTranslator, type Translator } from "./catalogue";
import app from "../../../mobile/lib/i18n/ar.json";
import web from "./ar-web.json";
import places from "./ar-places.json";

export type Lang = "en" | "ar";
export const arabicOffered = (env: string | undefined = process.env.NEXT_PUBLIC_LOCALES) => enabledLocales(env).includes("ar");

/** The lock-screen texts (expo.ts PUSH_TEXTS) in Arabic. Proposed wording, for Aux and Paul to confirm (#517). */
export const PUSH_TEXTS_AR: Readonly<Record<string, string>> = Object.freeze({
  "You have a new message.": "لديك رسالة جديدة.",
  "You have new messages.": "لديك رسائل جديدة.",
  "You have a game update.": "لديك تحديث بشأن مباراة.",
  "You have a booking update.": "لديك تحديث بشأن حجز.",
  "You have an account update.": "لديك تحديث بشأن حسابك.",
  "You have a lesson update.": "لديك تحديث بشأن درس.",
});

let translator: Translator | null = null;
const t = () => (translator ??= makeTranslator(web as Record<string, string>, app as Record<string, string>, places as Record<string, string>));

/** A notice text (the same English the website and the app show) in Arabic, or the English when no entry fits. */
export function noticeText(en: string, lang: Lang | null | undefined): string {
  return lang === "ar" ? t().translate(en) : en;
}

export const EMAIL_AR = Object.freeze({
  chatSubject: "MatchSlot: رسالة جديدة في مباراتك",
  chatLine: "هناك رسالة جديدة في إحدى مبارياتك. افتح المباراة لقراءتها.",
  open: "افتح:",
  footer: "لإيقاف هذه الرسائل، أوقف «راسلني بالبريد بشأن مبارياتي» في ملفك الشخصي.",
  subjectPrefix: "MatchSlot: ",
});

/** Normalises a language answer from the database: only "ar" changes anything. */
export const asLang = (v: unknown): Lang | null => (v === "ar" ? "ar" : v === "en" ? "en" : null);

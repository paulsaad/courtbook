import "server-only";
import nodemailer from "nodemailer";

/**
 * The dedicated deletion-code e-mail (DRAFT text for Paul's review, project doc "DELETION CODE 23 Dec" §A; the
 * consequences are the published /delete-account page's, 22 Dec). Arabic first, then English, in one e-mail, until
 * each person's language is known (draft 0169). Sent only to the account's own address (the caller passes the
 * address Supabase Auth holds for the signed-in user, never one from a request). No code is ever logged.
 */
export const SUBJECT = "تأكيد حذف حسابك في MatchSlot | Confirm deleting your MatchSlot account";

export function deletionCodeEmail(email: string, code: string): { subject: string; text: string } {
  const ar = [
    `طلبتَ حذف حساب MatchSlot المرتبط بالعنوان \u200E${email}\u200E.`,
    "",
    `رمز التأكيد: \u200E${code}\u200E`,
    "",
    "يُستخدم مرة واحدة، خلال 10 دقائق، وفقط في التطبيق أو المتصفح الذي طلبتَ منه حذف حسابك. لا يصلح لتسجيل الدخول.",
    "",
    "ماذا يحدث عند إدخال الرمز",
    "يُغلَق حسابك فوراً ويُسجَّل خروجك. لا يمكن التراجع عن ذلك.",
    "- يُحذف: اسمك، رقم هاتفك، تسجيل الدخول ببريدك، صورتك الشخصية، رياضاتك ومستوياتك، أنديتك المفضلة ومناطق اللعب المحفوظة، ملفك كمدرّب وقائمة عملائك، رسائل دردشة المباريات، إشعاراتك، وقائمة اللاعبين المحظورين.",
    "- يُلغى: حجوزاتك القادمة والمباريات التي تنظّمها، ويُبلَّغ لاعبوها. إن كنت مدرّباً، تُلغى دروسك القادمة ويُبلَّغ اللاعبون.",
    "- يبقى من دون اسمك: الحجوزات والمدفوعات والدروس السابقة ورسائل دردشة الدروس، كي تبقى سجلات الأندية والمدرّبين صحيحة.",
    "- نعمل على إنهاء حذف بياناتك خلال 30 يوماً. قد تبقى بعض المعلومات لفترة في نسخ احتياطية مشفّرة إلى أن تنتهي صلاحيتها.",
    "",
    "التفاصيل الكاملة (بالإنجليزية): https://matchslot.app/delete-account",
    "",
    "لم تطلب ذلك؟",
    "لا تُدخل الرمز ولا تعطه لأحد، ويبقى حسابك مفتوحاً.",
    "قد يكون شخص آخر مسجَّلاً في حسابك على جهاز آخر. راسلنا على matchslot.contact@gmail.com وسنساعدك.",
    "",
    "لن يطلب منك MatchSlot هذا الرمز أبداً، لا بالهاتف ولا بالرسائل ولا بالبريد الإلكتروني.",
  ];
  const en = [
    `You asked to delete the MatchSlot account for ${email}.`,
    "",
    `Your code: ${code}`,
    "",
    "It works once, for 10 minutes, and only in the app or browser where you asked to delete your account. It cannot be used to sign in.",
    "",
    "What happens when you enter it",
    "Your account is closed at once and you are signed out. This cannot be undone.",
    "- Deleted: your name, phone number, email sign-in, profile photo, playing levels and sports, favourite clubs and saved playing areas, coach profile and client list, game chat messages, notifications and blocked-player list.",
    "- Cancelled: your upcoming bookings and the games you organise; their players are told. If you are a coach, your upcoming lessons are cancelled and the players are told.",
    "- Kept without your name: past bookings, payments and lessons, and lesson chat messages, so that clubs' and coaches' records stay correct.",
    "- We aim to finish deleting your data within 30 days. Some information can stay for a while in encrypted backups until they expire.",
    "",
    "Full details: https://matchslot.app/delete-account",
    "",
    "Didn't ask for this?",
    "Don't enter the code, and don't give it to anyone. Your account stays open.",
    "Someone may be signed in to your account on another device. Write to matchslot.contact@gmail.com and we will help.",
    "",
    "MatchSlot will never ask you for this code by phone, message or e-mail.",
  ];
  return { subject: SUBJECT, text: [...ar, "", "MatchSlot", "", "--------", "", ...en, "", "MatchSlot"].join("\n") };
}

export type CodeMailer = (to: string, mail: { subject: string; text: string }) => Promise<void>;


/**
 * Which SMTP sends the code (26 Dec, Apple relay): a MatchSlot-domain sender when MAIL_SMTP_HOST, MAIL_SMTP_USER,
 * MAIL_SMTP_PASS and MAIL_FROM are all set (e.g. Resend's SMTP with an address on the verified matchslot.app domain,
 * SPF + DKIM aligned with the From domain, which Apple's relay can accept once registered); otherwise the existing
 * Gmail sender (GMAIL_USER, GMAIL_APP_PASSWORD). A half-configured domain sender is refused (null), never mixed.
 * Null when nothing usable is configured. Values are never logged.
 */
type MailConfig = { host: string; port: number; secure: boolean; user: string; pass: string; from: string };
export function codeMailConfig(env: Record<string, string | undefined> = process.env): MailConfig | null {
  const domain = [env.MAIL_SMTP_HOST, env.MAIL_SMTP_USER, env.MAIL_SMTP_PASS, env.MAIL_FROM];
  if (domain.some(Boolean)) {
    if (!domain.every(Boolean) || !/^[^@\s<>]+@[^@\s<>]+$/.test(env.MAIL_FROM as string)) return null;
    const port = Number(env.MAIL_SMTP_PORT ?? 465);
    if (!Number.isInteger(port) || port <= 0) return null;
    return { host: env.MAIL_SMTP_HOST as string, port, secure: port === 465, user: env.MAIL_SMTP_USER as string, pass: env.MAIL_SMTP_PASS as string, from: (env.MAIL_FROM as string).trim() };
  }
  if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) return null;
  return { host: "smtp.gmail.com", port: 465, secure: true, user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD, from: env.GMAIL_USER.trim() };
}

/** The address the deletion e-mail is sent from (the relay check compares it with APPLE_RELAY_SENDERS). */
export function codeMailSender(env: Record<string, string | undefined> = process.env): string | null {
  return codeMailConfig(env)?.from ?? null;
}

export function codeMailerFromEnv(env: Record<string, string | undefined> = process.env): CodeMailer | null {
  const c = codeMailConfig(env);
  if (!c) return null;
  const transport = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.pass } });
  return async (to, m) => { await transport.sendMail({ from: `MatchSlot <${c.from}>`, to, subject: m.subject, text: m.text }); };
}

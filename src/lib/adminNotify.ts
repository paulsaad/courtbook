/**
 * 0150 (Paul's brief 16 Dec, WS5): the email to MatchSlot for each submitted club application. Delivery goes through
 * the database outbox (admin_notifications): claim_admin_notifications leases due rows (no two runs send the same
 * email), finish_admin_notification records each outcome (sent; or retried with back-off; 'dead' after 12 attempts,
 * shown on the dashboard with "Send again"). Dedupe: one row per application revision, created by the submission
 * itself.
 *
 * The email carries a short summary and a link to the signed-in admin page. It never carries the applicant's
 * verification details and never a link that decides anything: approval only happens on the dashboard.
 *
 * Configuration (all required; until then nothing is claimed and the dashboard says email is not set up):
 *   ADMIN_NOTIFY_EMAIL  the recipient — Paul to confirm (NOT assumed to be the store/IARC contact address)
 *   GMAIL_USER, GMAIL_APP_PASSWORD  the sender (the same SMTP account the notification emails use)
 *   SITE_URL  the website address the link points to
 */
import { siteOrigin } from "@/lib/siteOrigin";

export type DueNotice = { id: string; lease: string; kind: string; application_id: string; club_name: string | null; country: string;
  town: string | null; applicant_name: string | null; kind_of_application: string; submitted_at: string | null; revision: number; matches: number };
type Res = { data: unknown; error: { message?: string; code?: string } | null };
export type NotifyClient = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<Res> };
export type Mailer = (m: { to: string; subject: string; text: string }) => Promise<void>;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function notifyRecipient(env: Record<string, string | undefined> = process.env): string | null {
  const to = (env.ADMIN_NOTIFY_EMAIL ?? "").trim();
  return EMAIL_RE.test(to) ? to : null;
}
export function notifyConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!notifyRecipient(env) && !!env.GMAIL_USER && !!env.GMAIL_APP_PASSWORD && !!siteOrigin(env.SITE_URL);
}

/** One line of plain text per fact; no verification details, no decision link. */
export function applicationEmail(n: DueNotice, site: string): { subject: string; text: string } {
  const club = (n.club_name ?? "Untitled club").replace(/[\r\n]+/g, " ").slice(0, 80);
  const where = [n.town, n.country].filter(Boolean).join(", ");
  const what = n.kind_of_application === "claim" ? "Claim of an existing club" : "New club";
  const subject = `New club application: ${club}${n.revision > 1 ? " (resubmitted)" : ""}`;
  const lines = [
    `${what}: ${club}${where ? ` (${where})` : ""}`,
    `Applicant: ${(n.applicant_name ?? "-").replace(/[\r\n]+/g, " ").slice(0, 80)}`,
    n.submitted_at ? `Sent: ${new Date(n.submitted_at).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })} (Beirut)` : null,
    n.revision > 1 ? `Revision ${n.revision} (sent again after changes were requested)` : null,
    n.matches > 0 ? `Possible duplicates: ${n.matches}, check before deciding.` : null,
    "",
    `Review it (sign-in required): ${site}/admin/applications/${n.application_id}`,
    "",
    "Decisions are taken only on the dashboard. This email cannot approve or reject anything.",
  ].filter((l): l is string => l !== null);
  return { subject, text: lines.join("\n") };
}

/** One sending run: claim up to `limit`, send each, record each outcome. Never throws for a single failed email. */
// the parameter is named `admin`: the client is always the service-role one (the retry worker), and CI's stage check
// reads calls on `admin` as service-role calls (website-stage-compat/extract.mjs)
export async function sendDueApplicationEmails(admin: NotifyClient, mail: Mailer, opts: { to: string; site: string; limit?: number; until?: number }) {
  const out = { claimed: 0, sent: 0, failed: 0 };
  const { data, error } = await admin.rpc("claim_admin_notifications", { p_limit: opts.limit ?? 10 });
  if (error) throw new Error(error.code ?? error.message ?? "claim_failed");
  for (const n of (data ?? []) as DueNotice[]) {
    out.claimed++;
    if (opts.until && Date.now() > opts.until) {   // out of time: give it back as a retry instead of leaving the lease
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: false, p_error: "run_out_of_time" });
      out.failed++; continue;
    }
    try {
      await mail({ to: opts.to, ...applicationEmail(n, opts.site) });
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: true });
      out.sent++;
    } catch (e) {
      const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "send_failed";
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: false, p_error: code });
      out.failed++;
    }
  }
  return out;
}

/** The SMTP mailer (the existing Gmail account). Imported lazily so routes that do not send stay light. */
export async function smtpMailer(env: Record<string, string | undefined> = process.env): Promise<Mailer> {
  const nodemailer = (await import("nodemailer")).default;
  const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD } });
  return async (m) => { await transport.sendMail({ from: `MatchSlot <${env.GMAIL_USER}>`, to: m.to, subject: m.subject, text: m.text }); };
}

// ------------------------------------------------------------------ 0154: emails to applicants about decisions
/**
 * Paul (17 Dec): each decision on a club application (approved, changes requested, not approved) is emailed to the
 * applicant's account address, once (the outbox row is unique per application, revision and decision; claims are
 * leased, so two runs never send the same email). The same notice is in the applicant's activity (written by the
 * database with the decision). Needs only the sender and the site address, not ADMIN_NOTIFY_EMAIL.
 */
export type DueDecision = { id: string; lease: string; application_id: string; decision: string; revision: number; club_name: string | null;
  club_slug: string | null; kind_of_application: string; relationship: string | null; reason: string | null; applicant_name: string | null; email: string | null };

export function senderConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.GMAIL_USER && !!env.GMAIL_APP_PASSWORD && !!siteOrigin(env.SITE_URL);
}

const oneLine = (s: string | null | undefined, max = 80) => (s ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max);

/** The applicant's email for one decision. Owner or manager wording follows the applicant's relationship to the club. */
export function decisionEmail(n: DueDecision, site: string): { subject: string; text: string } {
  const club = oneLine(n.club_name) || "your club";
  const hello = n.applicant_name ? `Hello ${oneLine(n.applicant_name, 60)},` : "Hello,";
  const reason = (n.reason ?? "").trim().slice(0, 600);
  if (n.decision === "approved") {
    const manager = n.relationship === "authorized_manager";
    const setup = n.club_slug ? `${site}/staff/${n.club_slug}/setup` : `${site}/for-clubs/applications`;
    return {
      subject: `Approved on MatchSlot: ${club}`,
      text: [hello, "",
        manager
          ? `MatchSlot approved your application for ${club}. The owner MatchSlot verified owns the club, and you are its manager.`
          : `MatchSlot approved your application for ${club}. You are the club's owner on MatchSlot.`,
        "", `Set up your club (sign-in required): ${setup}`, "",
        manager ? "Players can't see the club until its owner publishes it." : "Players can't see the club until you publish it.",
        ...(reason ? ["", `Note from MatchSlot: ${reason}`] : []),
      ].join("\n"),
    };
  }
  if (n.decision === "changes_requested") {
    return {
      subject: `MatchSlot asked for a change: ${club}`,
      text: [hello, "", `MatchSlot reviewed your application for ${club} and asked for a change:`, "", reason || "-", "",
        `Edit it and send it again (sign-in required): ${site}/for-clubs/apply?id=${n.application_id}`].join("\n"),
    };
  }
  return {
    subject: `Your club application: ${club}`,
    text: [hello, "", `MatchSlot did not approve your application for ${club}.`, "", `Reason: ${reason || "-"}`, "",
      `Your applications (sign-in required): ${site}/for-clubs/applications`].join("\n"),
  };
}

/** One sending run for applicants' decision emails. Before 0154 the claim does not exist: returns undefined, sends nothing. */
export async function sendDueDecisionEmails(admin: NotifyClient, mail: Mailer, opts: { site: string; limit?: number; until?: number }) {
  const out = { claimed: 0, sent: 0, failed: 0 };
  const { data, error } = await admin.rpc("claim_decision_emails", { p_limit: opts.limit ?? 10 });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return undefined;
    throw new Error(error.code ?? error.message ?? "claim_failed");
  }
  for (const n of (data ?? []) as DueDecision[]) {
    out.claimed++;
    if ((opts.until && Date.now() > opts.until) || !n.email) {
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: false, p_error: n.email ? "run_out_of_time" : "no_email" });
      out.failed++; continue;
    }
    try {
      await mail({ to: n.email, ...decisionEmail(n, opts.site) });
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: true });
      out.sent++;
    } catch (e) {
      const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "send_failed";
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: false, p_error: code });
      out.failed++;
    }
  }
  return out;
}

/** 0160: coaching e-mails (snapshots taken by the server when the application was sent or decided). */
export type DueCoachEmail = { id: string; lease: string; kind: "coach_application_submitted" | "coach_application_decision"; coach_application_id: string;
  email: string | null; snapshot: { revision?: number; applicant_name?: string | null; sports?: string[]; town?: string | null; decision?: string; reason?: string | null } };

export function coachEmail(n: DueCoachEmail, site: string): { subject: string; text: string } {
  const s = n.snapshot ?? {};
  const who = oneLine(s.applicant_name) || "A player";
  if (n.kind === "coach_application_submitted") {
    return {
      subject: `New coach application: ${who}${(s.revision ?? 1) > 1 ? " (resubmitted)" : ""}`,
      text: [`${who} applied to be listed as an independent coach on MatchSlot.`, "",
        `Sports: ${(s.sports ?? []).join(", ") || "-"}`, `Town: ${oneLine(s.town) || "-"}`, "",
        `Review it (admins, sign-in required): ${site}/admin/coach-applications?open=${n.coach_application_id}`].join("\n"),
    };
  }
  const hello = s.applicant_name ? `Hello ${oneLine(s.applicant_name, 60)},` : "Hello,";
  const reason = (s.reason ?? "").trim().slice(0, 600);
  if (s.decision === "approved") {
    return { subject: "You're listed as a coach on MatchSlot",
      text: [hello, "", "MatchSlot approved your coach application. Players can now find you in the coach directory.", "",
        `Your coach workspace (sign-in required): ${site}/coach/workspace`, ...(reason ? ["", `Note from MatchSlot: ${reason}`] : [])].join("\n") };
  }
  if (s.decision === "changes_requested") {
    return { subject: "MatchSlot asked for a change to your coach application",
      text: [hello, "", "MatchSlot reviewed your coach application and asked for a change:", "", reason || "-", "",
        `Edit it and send it again (sign-in required): ${site}/coach/apply`].join("\n") };
  }
  return { subject: "Your coach application on MatchSlot",
    text: [hello, "", "MatchSlot did not approve your coach application.", "", `Reason: ${reason || "-"}`, "", `Details (sign-in required): ${site}/coach/apply`].join("\n") };
}

/** One sending run for coaching e-mails: MatchSlot's notice goes to `to` (ADMIN_NOTIFY_EMAIL; skipped without it, kept
 *  pending), each decision to the applicant. Before 0160 the claim does not exist: returns undefined, sends nothing. */
export async function sendDueCoachEmails(admin: NotifyClient, mail: Mailer, opts: { to: string | null; site: string; limit?: number; until?: number }) {
  const out = { claimed: 0, sent: 0, failed: 0 };
  const { data, error } = await admin.rpc("claim_coach_emails", { p_limit: opts.limit ?? 10 });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return undefined;
    throw new Error(error.code ?? error.message ?? "claim_failed");
  }
  for (const n of (data ?? []) as DueCoachEmail[]) {
    out.claimed++;
    const to = n.kind === "coach_application_submitted" ? opts.to : n.email;
    if ((opts.until && Date.now() > opts.until) || !to) {
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: false, p_error: to ? "run_out_of_time" : "no_email" });
      out.failed++; continue;
    }
    try {
      await mail({ to, ...coachEmail(n, opts.site) });
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: true });
      out.sent++;
    } catch (e) {
      const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "send_failed";
      await admin.rpc("finish_admin_notification", { p_id: n.id, p_lease: n.lease, p_ok: false, p_error: code });
      out.failed++;
    }
  }
  return out;
}

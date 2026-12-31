import { NextResponse } from "next/server";
import { processDeletion, serviceDeps, type Outcome } from "@/lib/deletion/pipeline";
import { bearerMatches } from "@/lib/deletion/request";
import { report } from "@/lib/report";
import { finishRetryCheckIn, startRetryCheckIn } from "@/lib/deletion/monitor";
import { bounded } from "@/lib/bounded";
import { isMissingFunction } from "@/lib/missingFunction";
import { expireTokens } from "@/lib/apple/retention";
import { deliverNotices, recoverConfirmations, type NoticeRun, type RecoveryRun } from "@/lib/notices/retry";

/**
 * M2 (0086), R1: continues closed accounts whose processing is due (app closures, and website runs that failed part
 * way). Called by the Vercel schedule "deletion-retry" in vercel.json (GET, Authorization: Bearer CRON_SECRET). That
 * schedule is created INACTIVE on Preview branches and must be enabled per branch; enabling it is a separate approval.
 * Production gets it only through a reviewed release. An admin's Retry on /admin/deletions does the same for one record.
 *
 * Monitoring: a run that passed the bearer check sends Sentry cron check-ins (src/lib/deletion/monitor.ts): in_progress,
 * then ok (200) or error (any other status). Unauthenticated calls send none; a schedule that stops shows as missed.
 *
 * Caller: "Authorization: Bearer <CRON_SECRET>". With no CRON_SECRET (or one shorter than 32 characters) the route
 * answers 503 and does nothing. Takes no input: what to process comes from the database (deletions_due), never from
 * the request. Each record is leased, so overlapping calls cannot process the same record twice.
 *
 * First, requests made by older app versions (request-and-wait) whose 24-hour grace period has passed become closures
 * (promote_due_requests). At the end of a run that got that far, it records a heartbeat (record_deletion_worker_run):
 * the app offers one-step closing only while the heartbeat is under an hour old (review 23 Nov, finding 1).
 *
 * Then raises one alert per record that needs a person (held, or not finished after an hour or 3 runs): a fixed
 * message with the reason as a code; no account id. R2 (the Sentry rule that emails it) is a proposal only.
 * Answers counts only.
 *
 * 0119, LAST and on its own (5 s budget): delivers booking notices that could not be written at the moment of the
 * booking change (deliver_pending_notices; src/lib/notices/retry.ts). Its outcome is reported on its own and never
 * changes this run's status. Before 0119 is applied the answer and the heartbeat are exactly as before.
 * 0123, after it and in its own 4 s budget: recovers booking confirmations neither earlier path could write
 * (recoverConfirmations, same file). Under `confirmations`; reported on its own; never changes this run's status.
 * Before 0123 is applied there is no `confirmations` key.
 *
 * 0112 retention, ALWAYS (whatever the Apple configuration or the key): deletes any stored Apple token past its 72 hours
 * (alerted), first and within its own APPLE_EXPIRE_MS. Then, only if Sign in with Apple and APPLE_TOKEN_KEY are
 * configured, retries the revocations that are due within APPLE_MS. Counts under `apple`; a failure of either is the
 * problem "apple_tokens". Before 0112 is applied there is nothing to sweep (missing function: no problem).
 *
 * Status (review 24 Nov, PR #31): 200 only when the whole run succeeded. If a record failed, the alert check or an
 * alert's marking failed, or the heartbeat could not be recorded, it answers 500 with the same counts plus
 * `problems` (codes only), so the scheduler shows the run as failed. The status changes nothing else: failed records
 * stay due and are retried on the next run, and the heartbeat is recorded exactly as before (a run that got past the
 * due list counts as alive; per-record failures surface as alerts and here, not by pausing the app).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BUDGET_MS = 40_000;   // stop starting new records after this; the rest are picked up next time
const BATCH = 20;
const ALERTS = 10;          // alerts per run (each waits up to 2 s for Sentry); the rest are raised next run
const APPLE_EXPIRE_MS = 3_000;  // 0112 retention sweep: its own budget, before and independent of any call to Apple
const APPLE_MS = 8_000;     // Apple token retries per run (each revocation call gives up after 8 s; leased, so a cut run is safe)
const APPLE_BATCH = 10;
const NOTICE_MS = 5_000;    // 0119 notice delivery: its own budget, after everything above; never changes this run's status
const RECOVERY_MS = 4_000;  // 0123 confirmation recovery: its own budget, after notice delivery; never changes this run's status
const PUSH_MAINT_MS = 2_000; // 0124 retention (push data, read provenance): last, only with time left; never changes this run's status
const PUSH_MAINT_BEFORE_MS = 55_000;   // a run already this long skips it; the next run (15 min) prunes instead
const CLUB_RETENTION_MS = 2_000;        // 0145 note retention (WS2): its own budget, after the push retention
const CLUB_RETENTION_BEFORE_MS = 56_000;   // a run already this long skips it; the next run erases instead
const CLUB_APPS_MS = 6_000;              // 0150: emails to MatchSlot about club applications; its own budget, last
const CLUB_APPS_BEFORE_MS = 52_000;      // a run already this long skips it; the next run (15 min) sends instead

/** Why a run that got past the due list still answers 500 (codes only, never an account id). */
type Problem = "records_failed" | "attention_check" | "alert_marking" | "heartbeat" | "apple_tokens";

async function run(request: Request) {
  const auth = bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET);
  if (auth === "unset") return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (auth === "no") return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // from here on the caller is the scheduler (or a holder of the secret): monitored
  const startedAt = Date.now();
  const checkIn = startRetryCheckIn();
  let res: NextResponse;
  try {
    res = await runAuthorised();
  } catch (e) {
    await finishRetryCheckIn(checkIn, 500, startedAt);
    throw e;
  }
  await finishRetryCheckIn(checkIn, res.status, startedAt);
  return res;
}

/** The run itself, unchanged by the monitoring around it. */
async function runAuthorised(): Promise<NextResponse> {
  const deps = await serviceDeps();
  const promoted = await deps.rpc("promote_due_requests", {});
  if (promoted.error) {
    await report("deletionStepFailed", "account", { code: promoted.error.code ?? "promote" });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  const due = await deps.rpc("deletions_due", { p_limit: BATCH });
  if (due.error) {
    await report("deletionStepFailed", "account", { code: due.error.code ?? "due_list" });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  const subjects = (Array.isArray(due.data) ? due.data : []).filter((s): s is string => typeof s === "string");

  const counts: Record<Outcome["result"], number> = { done: 0, held: 0, skipped: 0, failed: 0, lease_lost: 0 };
  const started = Date.now();
  let processed = 0;
  for (const subject of subjects) {
    if (Date.now() - started > BUDGET_MS) break;
    try { counts[(await processDeletion(subject, deps)).result]++; } catch { counts.failed++; }
    processed++;
  }

  let alerts = 0;
  const problems: Problem[] = [];
  if (counts.failed > 0) problems.push("records_failed");

  // 0112, retention FIRST and on its own (review of 5779e43): tokens past their 72 hours are deleted whatever the Apple
  // configuration or the key, within their own short budget, before any call to Apple can use up the run.
  let apple: { revoked: number; retry: number; expired: number; swept: number } | undefined;
  const sweep = await bounded(APPLE_EXPIRE_MS, (signal) => expireTokens(deps, (e, c) => report(e, "account", { code: c }), signal));
  const swept = sweep.done ? sweep.value.swept : 0;
  if (!sweep.done || !sweep.value.ok) problems.push("apple_tokens");
  // then revocation, only when Sign in with Apple and the token key are configured, in its own budget
  const appleSetup = await import("@/lib/apple/routeDeps").then((m) => m.appleTokenSetup() ? m : null).catch(() => null);
  if (appleSetup) {
    const { revokeDue } = await import("@/lib/apple/storedTokens");
    const tokenDeps = appleSetup.appleTokenRevokeDeps(appleSetup.appleTokenSetup()!);
    const r = await bounded(APPLE_MS, (signal) => revokeDue(tokenDeps, APPLE_BATCH, signal));
    // a cut-off run is not a problem (the rest stays leased and due); failing to read them is
    if ((!r.done && r.reason === "error") || (r.done && !r.value.ok)) problems.push("apple_tokens");
    apple = { revoked: r.done ? r.value.revoked : 0, retry: r.done ? r.value.retry : 0, expired: (r.done ? r.value.expired : 0) + swept, swept };
  } else if (swept > 0) {
    apple = { revoked: 0, retry: 0, expired: swept, swept };
  }

  const attention = await deps.rpc("deletions_needing_attention", {});
  if (attention.error || !Array.isArray(attention.data)) {
    problems.push("attention_check");
    await report("deletionStepFailed", "account", { code: attention.error?.code ?? "attention" });
  } else {
    for (const row of (attention.data as Array<{ subject_id?: unknown; reason?: unknown }>).slice(0, ALERTS)) {
      if (typeof row?.subject_id !== "string") continue;
      if (Date.now() - started > BUDGET_MS + 10_000) break;   // stay well inside maxDuration
      await report("deletionNeedsAttention", "account", { code: row.reason === "held" ? "held" : "stuck" });
      const m = await deps.rpc("mark_deletion_alerted", { p_subject: row.subject_id });
      if (!m.error) alerts++;
      else if (!problems.includes("alert_marking")) problems.push("alert_marking");
    }
  }
  // 0119: booking notices that could not be written at once (docs/notifications/CONTRACT.md). Independent of the
  // deletion work: its outcome is reported on its own (Sentry, notices_health) and never added to `problems`.
  // Before 0119 (nothing to deliver) the answer and the heartbeat are exactly as they were: no `notices` key.
  const n = await bounded(NOTICE_MS, async () => {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    return deliverNotices(createAdminClient({ timeoutMs: NOTICE_MS }), (key, code) => report(key, "booking", { code }));
  });
  if (!n.done) await report("noticeRetryFailed", "booking", { code: n.reason });
  const notices: NoticeRun | "failed" | undefined = n.done ? (n.value.run ?? (n.value.skipped ? undefined : "failed")) : "failed";
  // 0123: confirmations owed from committed bookings (PR #292 §1.1), one booking per call, independent of the above
  const c = await bounded(RECOVERY_MS, async () => {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const until = Date.now() + RECOVERY_MS - 1_000;   // start no new call in the last second
    return recoverConfirmations(createAdminClient({ timeoutMs: RECOVERY_MS }), (key, code) => report(key, "booking", { code }), until);
  });
  if (!c.done) await report("confirmationRecoveryFailed", "booking", { code: c.reason });
  const confirmations: RecoveryRun | "failed" | undefined = c.done ? (c.value.run ?? (c.value.skipped ? undefined : "failed")) : "failed";
  // 0124 (7 Dec, privacy §15): the retention of push data and read provenance (outbox 7 d, provenance 30 d, devices
  // 90 d, unused marks 1 d) runs HERE, on this existing schedule, whether or not push sending is enabled: the sender
  // has no schedule until push is activated, but provenance is written by every mark from the moment 0124 is applied.
  // Batched deletes only. Before 0124 the function does not exist: nothing to prune, nothing reported.
  let pushRetention: Record<string, number> | "failed" | undefined;
  if (Date.now() - started < PUSH_MAINT_BEFORE_MS) {
    const pm = await bounded(PUSH_MAINT_MS, async () => {
      const { createAdminClient } = await import("@/lib/supabase/admin");
      const r = await createAdminClient({ timeoutMs: PUSH_MAINT_MS }).rpc("push_maintenance", {});
      if (r.error && isMissingFunction(r.error)) return undefined;
      if (r.error) throw new Error(r.error.code ?? "error");
      return (r.data ?? {}) as Record<string, number>;
    });
    if (!pm.done) await report("pushRetentionFailed", "push", { code: pm.reason });
    pushRetention = pm.done ? pm.value : "failed";
  }
  // 0145 (WS2, review of #435 round 2): the clubs' 400-day retention of booking notes runs HERE too, after the push
  // retention, in its own budget, batched (club_retention_maintenance: at most 5,000 notes per run, idempotent: what is
  // left is erased next run). A failure is recorded in the database (record_club_retention_failure, read by
  // club_retention_health on the admin page) and reported; notes still holding text after 401 days are reported as
  // overdue. Never changes this run's status. Before 0145 the function does not exist: nothing reported, no key.
  let clubRetention: Record<string, number> | "failed" | undefined;
  if (Date.now() - started < CLUB_RETENTION_BEFORE_MS) {
    const cr = await bounded(CLUB_RETENTION_MS, async () => {
      const { createAdminClient } = await import("@/lib/supabase/admin");
      const admin = createAdminClient({ timeoutMs: CLUB_RETENTION_MS });
      const r = await admin.rpc("club_retention_maintenance", {});
      if (r.error && isMissingFunction(r.error)) return undefined;
      if (r.error) { await admin.rpc("record_club_retention_failure", { p_code: r.error.code ?? "error" }); throw new Error(r.error.code ?? "error"); }
      return (r.data ?? {}) as Record<string, number>;
    });
    if (!cr.done) await report("clubRetentionFailed", "club", { code: cr.reason });
    else if (cr.value && Number(cr.value.notes_overdue ?? 0) > 0) await report("clubRetentionOverdue", "club", { code: "overdue" });
    clubRetention = cr.done ? cr.value : "failed";
  }
  // 0150 (Paul's brief 16 Dec, WS5): the emails to MatchSlot about submitted club applications are retried HERE, on this
  // existing schedule, in their own budget (the submission also tries once at once). Only when the recipient and the
  // sender are configured (notifyConfigured); until then the rows wait and the dashboard says email is not set up.
  // Before 0150 the function does not exist: nothing sent, no key. Never changes this run's status.
  let clubApplications: Record<string, number> | "failed" | undefined;
  if (Date.now() - started < CLUB_APPS_BEFORE_MS) {
    const { notifyConfigured, notifyRecipient, senderConfigured, sendDueApplicationEmails, sendDueDecisionEmails, sendDueCoachEmails, smtpMailer } = await import("@/lib/adminNotify");
    const { siteOrigin } = await import("@/lib/siteOrigin");
    if (senderConfigured()) {
      const ca = await bounded(CLUB_APPS_MS, async () => {
        const { createAdminClient } = await import("@/lib/supabase/admin");
        const admin = createAdminClient({ timeoutMs: CLUB_APPS_MS }) as never;
        const until = Date.now() + CLUB_APPS_MS - 1_500;
        let sent: Record<string, number> | undefined;
        try {
          // the emails to MatchSlot (needs the recipient too)
          if (notifyConfigured()) sent = await sendDueApplicationEmails(admin, await smtpMailer(),
            { to: notifyRecipient() as string, site: siteOrigin(process.env.SITE_URL) as string, limit: 10, until });
        } catch (e) { if (!(String((e as Error).message) === "PGRST202" || String((e as Error).message) === "42883")) throw e; }
        // 0154: the applicants' decision emails (before 0154: undefined, nothing sent)
        const d = await sendDueDecisionEmails(admin, await smtpMailer(), { site: siteOrigin(process.env.SITE_URL) as string, limit: 10, until });
        // 0160: coaching e-mails (MatchSlot's notice needs the recipient; each decision goes to the applicant)
        const k = await sendDueCoachEmails(admin, await smtpMailer(), { to: notifyConfigured() ? notifyRecipient() : null, site: siteOrigin(process.env.SITE_URL) as string, limit: 10, until });
        if (!sent && !d && !k) return undefined;
        return { ...(sent ?? {}), ...(d ? { decisions_sent: d.sent, decisions_failed: d.failed } : {}), ...(k ? { coach_sent: k.sent, coach_failed: k.failed } : {}) };
      });
      if (!ca.done) await report("clubApplicationEmailFailed", "club", { code: ca.reason });
      clubApplications = ca.done ? ca.value : "failed";
    }
  }
  const summary = { ...counts, remaining: subjects.length - processed, alerts, promoted: typeof promoted.data === "number" ? promoted.data : 0, ...(apple ? { apple } : {}), ...(notices ? { notices } : {}), ...(confirmations ? { confirmations } : {}), ...(pushRetention ? { pushRetention } : {}), ...(clubRetention ? { clubRetention } : {}), ...(clubApplications ? { clubApplications } : {}) };
  // the heartbeat: only a run that got this far counts (a failing run lets the app's one-step closing pause)
  const beat = await deps.rpc("record_deletion_worker_run", { p_counts: summary });
  if (beat.error) {
    problems.push("heartbeat");
    await report("deletionStepFailed", "account", { code: beat.error.code ?? "heartbeat" });
  }
  // a run with any problem is a failed run for the scheduler; nothing above depends on this status
  if (problems.length > 0) return NextResponse.json({ ...summary, error: "run_incomplete", problems }, { status: 500 });
  return NextResponse.json(summary);
}

export const GET = run;    // Vercel Cron calls GET
export const POST = run;

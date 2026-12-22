/**
 * 0124: one sender run (plan §3.6). Called by /api/internal/push/send. Every step is a database function executed as
 * the push_sender role (src/lib/push/client.ts): the run cannot reach any booking, payment, refund or credit function
 * (supabase/tests/push/push.sh checks the role's effective rights against every function and table).
 *
 *   1. push_prepare      events -> dirty accounts; alert jobs re-derived from the source tables; badge pass
 *   2. claim_push_work   due jobs, every authorisation re-checked at this moment; ready-to-send messages
 *   3. Expo              batches of 100 (src/lib/push/expo.ts)
 *   4. record_push_results  tickets, bounded retries, DeviceNotRegistered disables the device
 *   5. receipts          tickets older than 15 minutes
 *   6. push_maintenance  batched pruning (outbox 7 d, read provenance 30 d, devices 90 d)
 *
 * Within `budgetMs` it claims again while work remains (at most `maxBatches`). One run at a time is enforced by the
 * database (push_prepare answers busy; claims are SKIP LOCKED). Reports carry codes only.
 */
import { CREDENTIAL_ERRORS, EXPO_BATCH, checkReceipts, sendBatch, type Claimed, type JobResult, type Post } from "./expo";

type Answer = { data: unknown; error: { code?: string } | null };
export type PushDb = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<Answer> };
export type PushReport = (key: "pushRunFailed" | "pushSendFailed" | "pushDeviceDisabled", code?: string) => Promise<void>;
export type PushRun = {
  prepared: { events: number; notice_jobs: number; chat_jobs: number; syncs: number; busy: boolean } | null;
  claimed: number; sent: number; retrying: number; failed: number; receipts: number; maintenance: boolean;
};

const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

function parsePrepared(data: unknown): PushRun["prepared"] {
  const row = Array.isArray(data) ? (data.length === 1 ? data[0] : null) : data;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const f = ["events", "notice_jobs", "chat_jobs", "syncs"].map((k) => int(r[k]));
  if (f.some((x) => x === null) || typeof r.busy !== "boolean") return null;
  return { events: f[0]!, notice_jobs: f[1]!, chat_jobs: f[2]!, syncs: f[3]!, busy: r.busy };
}

function parseClaimed(data: unknown): Claimed[] | null {
  if (!Array.isArray(data)) return null;
  const out: Claimed[] = [];
  for (const x of data) {
    const r = x as Record<string, unknown>;
    if (int(r.job_id) === null || typeof r.token !== "string" || (r.platform !== "ios" && r.platform !== "android")
        || !r.data || typeof r.data !== "object" || int(r.ttl) === null) return null;
    out.push({ job_id: r.job_id as number, token: r.token, platform: r.platform, title: (r.title as string) ?? null, body: (r.body as string) ?? null,
               data: r.data as Record<string, unknown>, ttl: r.ttl as number, collapse: (r.collapse as string) ?? null,
               badge: typeof r.badge === "number" ? r.badge : null });
  }
  return out;
}

export async function runPushSender(db: PushDb, post: Post, report: PushReport,
                                    opts: { budgetMs?: number; maxBatches?: number; expoTimeoutMs?: number; now?: () => number; arabic?: boolean } = {}): Promise<PushRun> {
  const now = opts.now ?? Date.now;
  const until = now() + (opts.budgetMs ?? 40_000);
  const run: PushRun = { prepared: null, claimed: 0, sent: 0, retrying: 0, failed: 0, receipts: 0, maintenance: false };

  const p = await db.rpc("push_prepare", { p_accounts: 200 });
  if (p.error) { await report("pushRunFailed", p.error.code ?? "prepare"); return run; }
  run.prepared = parsePrepared(p.data);
  if (!run.prepared) { await report("pushRunFailed", "bad_result"); return run; }
  if (run.prepared.busy) return run;   // another run holds it: nothing more this time

  for (let b = 0; b < (opts.maxBatches ?? 5) && now() < until; b++) {
    const c = await db.rpc("claim_push_work", { p_limit: EXPO_BATCH });
    if (c.error) { await report("pushRunFailed", c.error.code ?? "claim"); break; }
    const jobs = parseClaimed(c.data);
    if (!jobs) { await report("pushRunFailed", "bad_claim"); break; }
    if (jobs.length === 0) break;
    run.claimed += jobs.length;
    // draft 0169: who chose Arabic, asked only where this server offers it (opts.arabic); a failure leaves English
    if (opts.arabic) {
      try {
        const l = await db.rpc("push_languages", { p_tokens: [...new Set(jobs.map((j) => j.token))] });
        const ar = new Set(l.error ? [] : ((l.data ?? []) as { token: unknown; language: unknown }[]).filter((r) => r.language === "ar").map((r) => r.token));
        for (const j of jobs) if (ar.has(j.token)) j.language = "ar";
      } catch { /* English */ }
    }
    const results: JobResult[] = await sendBatch(post, jobs, opts.expoTimeoutMs ?? 10_000);
    for (const r of results) {
      if (r.ok) run.sent++;
      else if (r.transient) run.retrying++;
      else run.failed++;
    }
    const permanent = new Set(results.filter((r): r is Extract<JobResult, { ok: false }> => !r.ok && !r.transient).map((r) => r.error));
    for (const code of permanent) await report(code === "DeviceNotRegistered" ? "pushDeviceDisabled" : "pushSendFailed", code);
    // 19 Dec: our credentials refused: retried, and reported every run until fixed (never only seen as a backlog)
    const credentials = new Set(results.filter((r): r is Extract<JobResult, { ok: false }> => !r.ok && CREDENTIAL_ERRORS.has(r.error)).map((r) => r.error));
    for (const code of credentials) await report("pushSendFailed", code);
    const rec = await db.rpc("record_push_results", { p_results: results });
    if (rec.error) { await report("pushRunFailed", rec.error.code ?? "record"); break; }   // jobs stay claimed 2 min, then retried
    if (jobs.length < EXPO_BATCH) break;
  }

  if (now() < until) {
    const due = await db.rpc("push_receipts_due", { p_limit: 300 });
    if (!due.error && Array.isArray(due.data) && due.data.length > 0) {
      const list = (due.data as { job_id: unknown; ticket: unknown }[])
        .filter((d) => int(d.job_id) !== null && typeof d.ticket === "string") as { job_id: number; ticket: string }[];
      const receipts = await checkReceipts(post, list, opts.expoTimeoutMs ?? 10_000);
      if (receipts.length > 0) {
        const r = await db.rpc("record_push_receipts", { p_receipts: receipts });
        if (r.error) await report("pushRunFailed", r.error.code ?? "receipts");
        else run.receipts = receipts.length;
        for (const code of new Set(receipts.filter((x) => !x.ok).map((x) => x.error ?? "unknown")))
          await report(code === "DeviceNotRegistered" ? "pushDeviceDisabled" : "pushSendFailed", code);
      }
    } else if (due.error) await report("pushRunFailed", due.error.code ?? "receipts_due");
  }

  const m = await db.rpc("push_maintenance", {});
  run.maintenance = !m.error;
  if (m.error) await report("pushRunFailed", m.error.code ?? "maintenance");
  return run;
}

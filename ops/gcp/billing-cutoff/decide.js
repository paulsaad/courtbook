'use strict';
/**
 * Pure decision for the billing cut-off: no Google calls, fully testable (decide.test.js).
 * docs/profile-photo/GCP-RUNBOOK.md §5. DRAFT: not deployed. Hardened 7 Dec after independent review (Paul §17).
 *
 * Google sends a budget notification SEVERAL TIMES A DAY whatever the spend, at least once, possibly duplicated or out
 * of order (docs: "Set up programmatic notifications", notification format). So every message is judged on its own
 * content, strictly, and the action is idempotent.
 *
 * Input:  the Pub/Sub message (attributes + base64 JSON data), the function's settings (env), and `now` and `ownProject`
 *         (the project the function runs in, read from the metadata server by index.js).
 * Output: { action: 'ignore', why }       not ours, malformed, misconfigured, outside the period policy
 *         { action: 'none', why, ... }    ours, below the amount
 *         { action: 'disable', project, dryRun, costAmount, budgetAmount, currencyCode, period }
 *
 * Defence in depth for "only matchslot-photo-screening":
 *   1. the target project comes ONLY from settings, never from the message;
 *   2. in PRODUCTION mode the target must be exactly matchslot-photo-screening, the budget amount exactly 100 SEK,
 *      the currency SEK, the budget id and billing account the configured ones;
 *   3. the target must equal the project the function itself runs in (a function deployed anywhere else can never act
 *      on the screening project, and the screening deployment can never act on another);
 *   4. the runtime identity holds Project Billing Manager on that project only (IAM; runbook §3).
 * The disposable drill (runbook §6) uses DRILL mode: a target matching ^matchslot-cutoff-drill-[a-z0-9]{4,12}$, its own
 * budget id, amount and currency, and still rule 3. A drill configuration can therefore never name the real project,
 * and the real deployment's checks are not relaxed for it.
 */
const PRODUCTION_PROJECT = 'matchslot-photo-screening';
const PRODUCTION_AMOUNT = 100;
const PRODUCTION_CURRENCY = 'SEK';
const DRILL_PROJECT = /^matchslot-cutoff-drill-[a-z0-9]{4,12}$/;
const BUDGET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BILLING_ACCOUNT = /^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$/;
const LATE_DAYS = 3;   // a previous period's report is still acted on during the first 3 days of the next period

/** A JSON number only: no strings, booleans, null, NaN, Infinity or negatives. */
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
/** Settings amounts: a plain decimal string only ("100", "100.5"). */
const settingAmount = (v) => (typeof v === 'string' && /^\d{1,7}(\.\d{1,2})?$/.test(v.trim()) ? Number(v.trim()) : null);

function settings(env) {
  const mode = (env.CUTOFF_MODE || '').trim();
  const target = (env.TARGET_PROJECT || '').trim();
  const budgetId = (env.EXPECTED_BUDGET_ID || '').trim();
  const account = (env.EXPECTED_BILLING_ACCOUNT || '').trim();
  const dry = (env.DRY_RUN || '').trim().toLowerCase();
  const resume = (env.RESUME_PERIOD || '').trim();
  if (mode !== 'production' && mode !== 'drill') return { ok: false, why: 'config_mode' };
  if (dry !== 'true' && dry !== 'false') return { ok: false, why: 'config_dry_run' };   // must be explicit
  if (!BUDGET_ID.test(budgetId)) return { ok: false, why: 'config_budget_id' };
  if (!BILLING_ACCOUNT.test(account)) return { ok: false, why: 'config_billing_account' };
  let expectedAmount, expectedCurrency;
  if (mode === 'production') {
    if (target !== PRODUCTION_PROJECT) return { ok: false, why: 'config_target_project' };
    expectedAmount = PRODUCTION_AMOUNT; expectedCurrency = PRODUCTION_CURRENCY;
  } else {
    if (!DRILL_PROJECT.test(target)) return { ok: false, why: 'config_target_project' };
    expectedAmount = settingAmount(env.DRILL_BUDGET_AMOUNT);
    expectedCurrency = (env.DRILL_CURRENCY || '').trim();
    if (expectedAmount === null || expectedAmount <= 0) return { ok: false, why: 'config_drill_amount' };
    if (!/^[A-Z]{3}$/.test(expectedCurrency)) return { ok: false, why: 'config_drill_currency' };
  }
  let resumePeriod = null;
  if (resume) {
    const t = Date.parse(resume);
    if (!Number.isFinite(t) || !/^\d{4}-\d{2}-\d{2}T/.test(resume)) return { ok: false, why: 'config_resume_period' };
    resumePeriod = new Date(t).toISOString();
  }
  return { ok: true, mode, target, budgetId, account, dryRun: dry === 'true', expectedAmount, expectedCurrency, resumePeriod };
}

/** The start of the month containing `d`, in UTC, and the start of the previous one (for the late-report window). */
function periodOf(iso) {
  const t = Date.parse(iso);
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(iso) || !Number.isFinite(t)) return null;
  return new Date(t);
}

function decide(message, env, now = new Date(), ownProject = null) {
  const s = settings(env);
  if (!s.ok) return { action: 'ignore', why: s.why };
  if (ownProject !== s.target) return { action: 'ignore', why: 'not_own_project' };

  const attrs = (message && message.attributes) || {};
  if (attrs.schemaVersion !== '1.0') return { action: 'ignore', why: 'schema_version' };
  if (attrs.budgetId !== s.budgetId) return { action: 'ignore', why: 'other_budget' };
  if (attrs.billingAccountId !== s.account) return { action: 'ignore', why: 'other_billing_account' };

  const raw = String((message && message.data) || '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 !== 0) return { action: 'ignore', why: 'unreadable' };
  let data;
  try { data = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); } catch (_) { return { action: 'ignore', why: 'unreadable' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { action: 'ignore', why: 'unreadable' };

  const cost = amount(data.costAmount);
  const budget = amount(data.budgetAmount);
  if (cost === null || budget === null || budget <= 0) return { action: 'ignore', why: 'malformed_amounts' };
  if (data.currencyCode !== s.expectedCurrency) return { action: 'ignore', why: 'wrong_currency' };
  if (data.budgetAmountType !== 'SPECIFIED_AMOUNT') return { action: 'ignore', why: 'budget_type' };
  if (budget !== s.expectedAmount) return { action: 'ignore', why: 'wrong_budget_amount' };   // someone changed the budget: a human looks

  // Period policy (runbook §5.3): act on the current period, and on the previous one only during the first LATE_DAYS
  // days of the current one (a late report of real spend). Older periods and future-dated ones are ignored. A period
  // named in RESUME_PERIOD (set when billing is restored by hand) is ignored entirely, so an old or repeated message for
  // the period that caused the cut-off cannot disconnect billing again right after an authorised recovery.
  const start = periodOf(data.costIntervalStart);
  if (!start) return { action: 'ignore', why: 'unreadable_period' };
  const nowT = now.getTime();
  if (start.getTime() > nowT + 24 * 3600 * 1000) return { action: 'ignore', why: 'future_period' };
  const currentStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 12 * 3600 * 1000;   // tolerant of the account's time zone
  const age = nowT - start.getTime();
  const isCurrent = start.getTime() >= currentStart;
  const isLatePrevious = !isCurrent && age <= (31 + LATE_DAYS) * 24 * 3600 * 1000 && nowT - currentStart <= (LATE_DAYS * 24 + 12) * 3600 * 1000;
  if (!isCurrent && !isLatePrevious) return { action: 'ignore', why: 'old_period' };
  const period = start.toISOString();
  if (s.resumePeriod && period === s.resumePeriod) return { action: 'ignore', why: 'resumed_period' };

  if (cost < budget) return { action: 'none', why: 'below_budget', costAmount: cost, budgetAmount: budget, period };
  return { action: 'disable', project: s.target, dryRun: s.dryRun, costAmount: cost, budgetAmount: budget, currencyCode: data.currencyCode, period };
}

module.exports = { decide, settings, PRODUCTION_PROJECT };

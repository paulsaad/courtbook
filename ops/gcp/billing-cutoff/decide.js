'use strict';
/**
 * Pure decision for the billing cut-off. No Google calls here, so it is fully testable.
 * docs/profile-photo/GCP-RUNBOOK.md §5. DRAFT: not deployed.
 *
 * Input: the Pub/Sub message the budget sends (attributes + base64 JSON data) and the function's settings.
 * Output: one of
 *   { action: 'ignore', why }   - not our budget, malformed, misconfigured
 *   { action: 'none', why }     - our budget, still below the amount
 *   { action: 'disable', project, dryRun, costAmount, budgetAmount, currencyCode }
 * The project is ALWAYS the configured TARGET_PROJECT, never anything read from the message.
 */
const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

function settings(env) {
  const target = (env.TARGET_PROJECT || '').trim();
  const budgetId = (env.EXPECTED_BUDGET_ID || '').trim();
  const dry = (env.DRY_RUN || '').trim().toLowerCase();
  if (!PROJECT_ID.test(target)) return { ok: false, why: 'config_target_project' };
  if (!budgetId) return { ok: false, why: 'config_budget_id' };
  if (dry !== 'true' && dry !== 'false') return { ok: false, why: 'config_dry_run' }; // must be explicit
  return { ok: true, target, budgetId, dryRun: dry === 'true' };
}

function decide(message, env) {
  const s = settings(env);
  if (!s.ok) return { action: 'ignore', why: s.why };
  const attrs = (message && message.attributes) || {};
  if (attrs.budgetId !== s.budgetId) return { action: 'ignore', why: 'other_budget' };
  let data;
  try {
    data = JSON.parse(Buffer.from(String((message && message.data) || ''), 'base64').toString('utf8'));
  } catch (_) {
    return { action: 'ignore', why: 'unreadable' };
  }
  const cost = Number(data && data.costAmount);
  const budget = Number(data && data.budgetAmount);
  if (!Number.isFinite(cost) || !Number.isFinite(budget) || budget <= 0 || cost < 0) {
    return { action: 'ignore', why: 'malformed_amounts' };
  }
  if (cost < budget) return { action: 'none', why: 'below_budget', costAmount: cost, budgetAmount: budget };
  return {
    action: 'disable', project: s.target, dryRun: s.dryRun,
    costAmount: cost, budgetAmount: budget, currencyCode: String((data && data.currencyCode) || ''),
  };
}

module.exports = { decide, settings };

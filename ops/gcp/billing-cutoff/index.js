'use strict';
/**
 * Billing cut-off for the photo-screening project only. DRAFT: not deployed. Hardened 7 Dec (Paul §17).
 * Trigger: the budget's Pub/Sub topic `matchslot-budget-alerts` (an Eventarc trigger). Runbook §5.
 * Runs as matchslot-billing-cutoff@matchslot-photo-screening.iam.gserviceaccount.com: Project Billing Manager on that
 * project only, so even a fault here cannot change billing on any other project.
 *
 * It NEVER re-enables billing: the only billing write is updateProjectBillingInfo with an EMPTY billing account
 * (index.test.js checks the source). Idempotent: a duplicate message after the cut-off finds billing already off.
 * Errors: a PERMANENT Google error (permission refused, not found, invalid, unauthenticated) is logged with its code and
 * NOT rethrown:
 * redelivery cannot fix it, and a log-based alert on `result=error_permanent` tells a person (runbook §9). EVERY other
 * error (timeouts, unavailable, a lost answer, an unknown error) is rethrown, so Pub/Sub redelivers (retry on failure,
 * bounded by the subscription's retention); a repeat after a lost answer finds billing already off.
 * Logs one JSON line per message: decision, amounts, period, result. No personal data, no secrets.
 */
const { decide } = require('./decide');

const log = (o) => console.log(JSON.stringify({ component: 'billing-cutoff', ...o }));
const PERMANENT = new Set([3, 5, 7, 9, 16]);   // gRPC INVALID_ARGUMENT, NOT_FOUND, PERMISSION_DENIED, FAILED_PRECONDITION, UNAUTHENTICATED

/** The project this function runs in, from the metadata server (never from the message). */
async function metadataProject(fetchImpl = fetch) {
  const r = await fetchImpl('http://metadata.google.internal/computeMetadata/v1/project/project-id', {
    headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(3000),
  });
  if (!r.ok) throw Object.assign(new Error('metadata'), { code: 14 });
  return (await r.text()).trim();
}

/** One message. `deps`: { billing: { getProjectBillingInfo, updateProjectBillingInfo }, ownProject: () => Promise<string>, now: () => Date } */
async function handle(message, env, deps) {
  let own;
  try { own = await deps.ownProject(); } catch (e) { log({ action: 'error', result: 'error_transient', code: 'metadata' }); throw e; }
  const d = decide(message, env, deps.now(), own);
  if (d.action !== 'disable') { log(d); return d; }
  const name = `projects/${d.project}`;
  try {
    const [info] = await deps.billing.getProjectBillingInfo({ name });
    if (!info || info.billingEnabled !== true) { const out = { ...d, result: 'already_disabled' }; log(out); return out; }
    if (d.dryRun) { const out = { ...d, result: 'dry_run_would_disable' }; log(out); return out; }
    await deps.billing.updateProjectBillingInfo({ name, projectBillingInfo: { billingAccountName: '' } });
    const out = { ...d, result: 'billing_disabled' }; log(out); return out;
  } catch (e) {
    const code = typeof e?.code === 'number' ? e.code : null;
    if (code !== null && PERMANENT.has(code)) { const out = { ...d, result: 'error_permanent', code }; log(out); return out; }
    log({ ...d, result: 'error_transient', code: code ?? 'unknown' }); throw e;   // anything else, a lost answer included: redelivered
  }
}

module.exports = { handle, metadataProject };

// Registered only when running as a function (not when the tests require this file).
if (process.env.FUNCTION_TARGET || process.env.K_SERVICE) {
  const functions = require('@google-cloud/functions-framework');
  const { CloudBillingClient } = require('@google-cloud/billing');
  const billing = new CloudBillingClient();
  functions.cloudEvent('stopBilling', async (cloudEvent) => {
    await handle(cloudEvent && cloudEvent.data && cloudEvent.data.message, process.env,
      { billing, ownProject: () => metadataProject(), now: () => new Date() });
  });
}

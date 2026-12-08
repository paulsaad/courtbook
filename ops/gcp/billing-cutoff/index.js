'use strict';
/**
 * Billing cut-off for the photo-screening project only. DRAFT: not deployed. Hardened 7 Dec (Paul §17).
 * Trigger: the budget's Pub/Sub topic `matchslot-budget-alerts` (an Eventarc trigger). Runbook §5.
 * Runs as matchslot-billing-cutoff@matchslot-photo-screening.iam.gserviceaccount.com: Project Billing Manager on that
 * project only, so even a fault here cannot change billing on any other project.
 *
 * It NEVER re-enables billing: the only billing write is updateProjectBillingInfo with an EMPTY billing account
 * (index.test.js checks the source). Idempotent: a duplicate message after the cut-off finds billing already off.
 * Errors: a PERMANENT Google error (permission refused, not found, invalid, failed precondition such as a project locked
 * to its billing account, unauthenticated) is logged with its code and NOT rethrown:
 * redelivery cannot fix it, and a log-based alert on `result=error_permanent` tells a person (runbook §9). EVERY other
 * error (timeouts, unavailable, a lost answer, an unknown error) is rethrown, so Pub/Sub redelivers (retry on failure,
 * bounded by the subscription's retention); a repeat after a lost answer finds billing already off.
 * Logs one JSON line per message: decision, amounts, period, result. No personal data, no secrets.
 */
const { decide } = require('./decide');

/** Cloud Logging reads `severity` from a JSON line. ERROR: a person must look (alert on severity>=ERROR, runbook §9):
 *  a Google error, a misconfiguration (every config_* ignore: an armed function that ignores everything is a cap that
 *  silently does not exist), a deployment in the wrong project, or a write that did not take effect.
 *  WARNING: a disable decision (acted, already off, or dry run). INFO: everything else. */
const severity = (o) => {
  if (o.result === 'error_permanent' || o.result === 'error_transient' || o.result === 'update_not_effective') return 'ERROR';
  if (o.action === 'error') return 'ERROR';
  if (o.action === 'ignore' && (/^config_/.test(o.why || '') || o.why === 'not_own_project')) return 'ERROR';
  if (o.action === 'disable') return 'WARNING';
  return 'INFO';
};
const log = (o) => console.log(JSON.stringify({ severity: severity(o), component: 'billing-cutoff', ...o }));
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
    // Only an explicit `false` counts as off. An unknown state (no answer body, the field missing) is treated as ON: the
    // write below is idempotent (an empty account on an unlinked project changes nothing), so acting is the safe side.
    if (info && info.billingEnabled === false) { const out = { ...d, result: 'already_disabled' }; log(out); return out; }
    if (d.dryRun) { const out = { ...d, result: 'dry_run_would_disable', stateKnown: !!info && info.billingEnabled === true }; log(out); return out; }
    const [after] = await deps.billing.updateProjectBillingInfo({ name, projectBillingInfo: { billingAccountName: '' } });
    // Partial success: the write was accepted but the answer still says billing is on. Rethrown, so Pub/Sub redelivers
    // and the next delivery reads the state again (and writes again if it is still on).
    if (after && after.billingEnabled === true) {
      log({ ...d, result: 'update_not_effective' });
      throw Object.assign(new Error('billing still enabled after the update'), { code: 'not_effective' });
    }
    const out = { ...d, result: 'billing_disabled' }; log(out); return out;
  } catch (e) {
    if (e?.code === 'not_effective') throw e;   // already logged above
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

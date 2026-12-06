'use strict';
/**
 * Billing cut-off for the photo-screening project only. DRAFT: not deployed.
 * Trigger: the budget's Pub/Sub topic (billing-alerts). docs/profile-photo/GCP-RUNBOOK.md §5.
 * Runs as billing-cutoff@<project>, which holds Project Billing Manager on that project and nothing else, so even a
 * fault here cannot change billing on any other project.
 * Never throws for a decision; logs one JSON line per message (no personal data, no secrets).
 */
const functions = require('@google-cloud/functions-framework');
const { CloudBillingClient } = require('@google-cloud/billing');
const { decide } = require('./decide');

const billing = new CloudBillingClient();
const log = (o) => console.log(JSON.stringify({ component: 'billing-cutoff', ...o }));

functions.cloudEvent('stopBilling', async (cloudEvent) => {
  const message = cloudEvent && cloudEvent.data && cloudEvent.data.message;
  const d = decide(message, process.env);
  if (d.action !== 'disable') { log(d); return; }

  const name = `projects/${d.project}`;
  const [info] = await billing.getProjectBillingInfo({ name });
  if (!info.billingEnabled) { log({ ...d, result: 'already_disabled' }); return; }
  if (d.dryRun) { log({ ...d, result: 'dry_run_would_disable' }); return; }

  await billing.updateProjectBillingInfo({ name, projectBillingInfo: { billingAccountName: '' } });
  log({ ...d, result: 'billing_disabled' });
});

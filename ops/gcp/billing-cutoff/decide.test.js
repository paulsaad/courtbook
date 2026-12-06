'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { decide } = require('./decide');

const env = { TARGET_PROJECT: 'matchslot-photo-screening', EXPECTED_BUDGET_ID: 'b-123', DRY_RUN: 'false' };
const msg = (data, budgetId = 'b-123') => ({
  attributes: { budgetId, billingAccountId: '000000-000000-000000', schemaVersion: '1.0' },
  data: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)).toString('base64'),
});
const at = (cost, budget = 100) => ({ budgetDisplayName: 'x', costAmount: cost, budgetAmount: budget, currencyCode: 'SEK', costIntervalStart: '2026-12-01T08:00:00Z', budgetAmountType: 'SPECIFIED_AMOUNT' });

test('below the amount: nothing', () => assert.equal(decide(msg(at(99.99)), env).action, 'none'));
test('at the amount: disable', () => assert.equal(decide(msg(at(100)), env).action, 'disable'));
test('above: disable the configured project, never one from the message', () => {
  const d = decide(msg({ ...at(250), projectId: 'courtbook-other' }), env);
  assert.deepEqual([d.action, d.project, d.dryRun], ['disable', 'matchslot-photo-screening', false]);
});
test('dry run is carried through', () => assert.equal(decide(msg(at(250)), { ...env, DRY_RUN: 'true' }).dryRun, true));
test('another budget: ignored', () => assert.equal(decide(msg(at(999), 'other'), env).why, 'other_budget'));
test('missing budget id attribute: ignored', () => assert.equal(decide({ data: msg(at(999)).data }, env).why, 'other_budget'));
test('unreadable data: ignored', () => assert.equal(decide(msg('not json'), env).why, 'unreadable'));
test('missing or non-numeric amounts: ignored', () => {
  assert.equal(decide(msg({ costAmount: 'x', budgetAmount: 100 }), env).why, 'malformed_amounts');
  assert.equal(decide(msg({ costAmount: 5 }), env).why, 'malformed_amounts');
  assert.equal(decide(msg(at(5, 0)), env).why, 'malformed_amounts');
});
test('settings must be complete and explicit', () => {
  assert.equal(decide(msg(at(999)), { ...env, TARGET_PROJECT: '' }).why, 'config_target_project');
  assert.equal(decide(msg(at(999)), { ...env, TARGET_PROJECT: 'Bad_Project' }).why, 'config_target_project');
  assert.equal(decide(msg(at(999)), { ...env, EXPECTED_BUDGET_ID: '' }).why, 'config_budget_id');
  assert.equal(decide(msg(at(999)), { ...env, DRY_RUN: undefined }).why, 'config_dry_run');
  assert.equal(decide(msg(at(999)), { ...env, DRY_RUN: 'yes' }).why, 'config_dry_run');
});
test('no message at all: ignored', () => assert.equal(decide(undefined, env).action, 'ignore'));

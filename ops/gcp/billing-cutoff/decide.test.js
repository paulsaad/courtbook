'use strict';
// node --test. Every case of Paul's §17 list (7 Dec): amounts, currency, budget, schema, encoding, periods, duplicates,
// configuration, dry run, billing state, Google errors, lost answers, repeated invocation, never re-enabling.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { decide, settings } = require('./decide');
const { handle } = require('./index');

const BUDGET = '0e086c2c-cedd-42fe-b1ea-3771627a86c4';
const ACCOUNT = '01ABCD-23EF45-6789AB';
const env = { CUTOFF_MODE: 'production', TARGET_PROJECT: 'matchslot-photo-screening', EXPECTED_BUDGET_ID: BUDGET,
              EXPECTED_BILLING_ACCOUNT: ACCOUNT, DRY_RUN: 'false' };
const OWN = 'matchslot-photo-screening';
const NOW = new Date('2026-12-15T12:00:00Z');
const enc = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64');
const msg = (data, attrs = {}) => ({ attributes: { budgetId: BUDGET, billingAccountId: ACCOUNT, schemaVersion: '1.0', ...attrs }, data: enc(data) });
const at = (cost, o = {}) => ({ budgetDisplayName: 'MatchSlot screening', costAmount: cost, budgetAmount: 100, currencyCode: 'SEK',
                                costIntervalStart: '2026-12-01T08:00:00Z', budgetAmountType: 'SPECIFIED_AMOUNT', ...o });
const go = (m, e = env, now = NOW, own = OWN) => decide(m, e, now, own);

test('cost below 100 SEK: nothing', () => assert.deepEqual([go(msg(at(99.99))).action, go(msg(at(0))).action], ['none', 'none']));
test('cost exactly 100 SEK: disable', () => assert.equal(go(msg(at(100))).action, 'disable'));
test('cost above: disable the configured project, never one named in the message', () => {
  const d = go(msg({ ...at(250), projectId: 'courtbook-other', project: 'courtbook' }));
  assert.deepEqual([d.action, d.project, d.dryRun, d.currencyCode], ['disable', 'matchslot-photo-screening', false, 'SEK']);
});
test('wrong or missing currency: ignored', () => {
  assert.equal(go(msg(at(500, { currencyCode: 'USD' }))).why, 'wrong_currency');
  const noCur = { ...at(500) };
  delete noCur.currencyCode;
  assert.equal(go(msg(noCur)).why, 'wrong_currency');
});
test('wrong budget amount (the budget was changed): ignored, a person looks', () => assert.equal(go(msg(at(500, { budgetAmount: 1000 }))).why, 'wrong_budget_amount'));
test('a budget set from last month (not a fixed amount): ignored', () => assert.equal(go(msg(at(500, { budgetAmountType: 'LAST_MONTH_COST' }))).why, 'budget_type'));
test('wrong or missing budget id, wrong billing account: ignored', () => {
  assert.equal(go(msg(at(500), { budgetId: 'de72f49d-779b-4945-a127-4d6ce8def0bb' })).why, 'other_budget');
  assert.equal(go({ attributes: { billingAccountId: ACCOUNT, schemaVersion: '1.0' }, data: enc(at(500)) }).why, 'other_budget');
  assert.equal(go(msg(at(500), { billingAccountId: '000000-000000-000000' })).why, 'other_billing_account');
});
test('another schema version: ignored', () => {
  assert.equal(go(msg(at(500), { schemaVersion: '2.0' })).why, 'schema_version');
  assert.equal(go(msg(at(500), { schemaVersion: undefined })).why, 'schema_version');
});
test('malformed base64 and malformed JSON: ignored', () => {
  assert.equal(go({ ...msg(at(500)), data: 'not base64 !!' }).why, 'unreadable');
  assert.equal(go({ ...msg(at(500)), data: enc('{"costAmount": 500,') }).why, 'unreadable');
  assert.equal(go({ ...msg(at(500)), data: enc('[1,2]') }).why, 'unreadable');
  assert.equal(go({ ...msg(at(500)), data: enc('null') }).why, 'unreadable');
  assert.equal(go({ ...msg(at(500)), data: '' }).why, 'unreadable');
});
test('null, boolean, empty, string, negative and non-finite amounts: ignored (strict numbers only)', () => {
  for (const bad of [null, true, false, '', '500', '5e2', [], {}, -1, Number.NaN]) {
    assert.equal(go(msg(at(bad))).why, 'malformed_amounts', `cost ${JSON.stringify(bad)}`);
    assert.equal(go(msg(at(500, { budgetAmount: bad }))).why, 'malformed_amounts', `budget ${JSON.stringify(bad)}`);
  }
  assert.equal(go({ ...msg(at(500)), data: enc('{"costAmount": 1e400, "budgetAmount": 100}') }).why, 'malformed_amounts');
  assert.equal(go(msg(at(500, { budgetAmount: 0 }))).why, 'malformed_amounts');
});
test('periods: current acted on; previous only in the first 3 days of the next; older and future ignored', () => {
  const nov = { costIntervalStart: '2026-11-01T07:00:00Z' };
  assert.equal(go(msg(at(500, nov)), env, new Date('2026-12-02T10:00:00Z')).action, 'disable');   // late report of real spend
  assert.equal(go(msg(at(500, nov)), env, new Date('2026-12-05T10:00:00Z')).why, 'old_period');
  assert.equal(go(msg(at(500, { costIntervalStart: '2026-10-01T07:00:00Z' }))).why, 'old_period');
  assert.equal(go(msg(at(500, { costIntervalStart: '2027-02-01T08:00:00Z' }))).why, 'future_period');
  for (const bad of ['2026-12-01', 'yesterday', '', null, 5]) assert.equal(go(msg(at(500, { costIntervalStart: bad }))).why, 'unreadable_period');
});
test('after a manual recovery: the period named in RESUME_PERIOD never disconnects again; the next period does', () => {
  const resumed = { ...env, RESUME_PERIOD: '2026-12-01T08:00:00Z' };
  assert.equal(go(msg(at(500)), resumed).why, 'resumed_period');
  assert.equal(go(msg(at(500, { costIntervalStart: '2027-01-01T08:00:00Z' })), resumed, new Date('2027-01-02T00:00:00Z')).action, 'disable');
  assert.equal(go(msg(at(500)), { ...env, RESUME_PERIOD: 'soon' }).why, 'config_resume_period');
});
test('duplicate messages give the same decision (the action itself is idempotent, see handle)', () => {
  const m = msg(at(150));
  assert.deepEqual(go(m), go(m));
});
test('the function acts only on the project it runs in', () => {
  assert.equal(go(msg(at(500)), env, NOW, 'courtbook-staging').why, 'not_own_project');
  assert.equal(go(msg(at(500)), env, NOW, null).why, 'not_own_project');
});
test('configuration must be complete, explicit and, in production, exactly the screening project', () => {
  assert.equal(go(msg(at(500)), { ...env, CUTOFF_MODE: '' }).why, 'config_mode');
  assert.equal(go(msg(at(500)), { ...env, TARGET_PROJECT: 'courtbook-staging' }, NOW, 'courtbook-staging').why, 'config_target_project');
  assert.equal(go(msg(at(500)), { ...env, TARGET_PROJECT: '' }).why, 'config_target_project');
  assert.equal(go(msg(at(500)), { ...env, EXPECTED_BUDGET_ID: 'b-123' }).why, 'config_budget_id');
  assert.equal(go(msg(at(500)), { ...env, EXPECTED_BILLING_ACCOUNT: '' }).why, 'config_billing_account');
  for (const dry of [undefined, '', 'yes', '1']) assert.equal(go(msg(at(500)), { ...env, DRY_RUN: dry }).why, 'config_dry_run');
});
test('drill mode: only a matchslot-cutoff-drill-* project, with its own amount and currency; never the real one', () => {
  const drill = { ...env, CUTOFF_MODE: 'drill', TARGET_PROJECT: 'matchslot-cutoff-drill-a1b2', DRILL_BUDGET_AMOUNT: '1', DRILL_CURRENCY: 'SEK' };
  assert.equal(go(msg(at(2, { budgetAmount: 1 })), drill, NOW, 'matchslot-cutoff-drill-a1b2').action, 'disable');
  assert.equal(go(msg(at(2, { budgetAmount: 1 })), { ...drill, TARGET_PROJECT: 'matchslot-photo-screening' }).why, 'config_target_project');
  assert.equal(go(msg(at(2, { budgetAmount: 1 })), drill, NOW, 'matchslot-photo-screening').why, 'not_own_project');
  assert.equal(settings({ ...drill, DRILL_BUDGET_AMOUNT: 'x' }).why, 'config_drill_amount');
});
test('dry run is carried through', () => assert.equal(go(msg(at(250)), { ...env, DRY_RUN: 'true' }).dryRun, true));

// handle(): the Google side, with a fake billing client
const fake = (o = {}) => {
  const calls = [];
  return { calls, billing: {
    getProjectBillingInfo: async (a) => { calls.push(['get', a]); if (o.getError) throw o.getError; return [{ billingEnabled: o.enabled ?? true }]; },
    updateProjectBillingInfo: async (a) => { calls.push(['update', a]); if (o.updateError) throw o.updateError; return [{}]; },
  } };
};
const deps = (f, own = OWN) => ({ billing: f.billing, ownProject: async () => own, now: () => NOW });
const quiet = (t) => { const l = console.log; console.log = () => {}; return t().finally(() => { console.log = l; }); };

test('disable: one get, one update with an EMPTY billing account (unlinks), for the screening project only', () => quiet(async () => {
  const f = fake();
  const r = await handle(msg(at(150)), env, deps(f));
  assert.equal(r.result, 'billing_disabled');
  assert.deepEqual(f.calls, [['get', { name: 'projects/matchslot-photo-screening' }], ['update', { name: 'projects/matchslot-photo-screening', projectBillingInfo: { billingAccountName: '' } }]]);
}));
test('billing already disabled (a duplicate, a repeat after a lost answer): no update', () => quiet(async () => {
  const f = fake({ enabled: false });
  assert.equal((await handle(msg(at(150)), env, deps(f))).result, 'already_disabled');
  assert.equal(f.calls.filter((c) => c[0] === 'update').length, 0);
}));
test('dry run: reads, never updates', () => quiet(async () => {
  const f = fake();
  assert.equal((await handle(msg(at(150)), { ...env, DRY_RUN: 'true' }, deps(f))).result, 'dry_run_would_disable');
  assert.equal(f.calls.filter((c) => c[0] === 'update').length, 0);
}));
test('below the amount, or not ours: no Google call at all', () => quiet(async () => {
  for (const m of [msg(at(10)), msg(at(500), { budgetId: 'de72f49d-779b-4945-a127-4d6ce8def0bb' })]) {
    const f = fake(); await handle(m, env, deps(f)); assert.equal(f.calls.length, 0);
  }
}));
test('Billing API unavailable or timing out: rethrown, so Pub/Sub redelivers', () => quiet(async () => {
  for (const code of [14, 4, 13, undefined]) {
    await assert.rejects(handle(msg(at(150)), env, deps(fake({ getError: Object.assign(new Error('x'), { code }) }))));
  }
}));
test('permission refused (or not found): logged as a permanent error, not retried forever', () => quiet(async () => {
  for (const code of [7, 5, 16]) {
    const r = await handle(msg(at(150)), env, deps(fake({ updateError: Object.assign(new Error('denied'), { code }) })));
    assert.deepEqual([r.result, r.code], ['error_permanent', code]);
  }
}));
test('the answer to the update is lost: rethrown; the redelivery finds billing off and does nothing more', () => quiet(async () => {
  await assert.rejects(handle(msg(at(150)), env, deps(fake({ updateError: Object.assign(new Error('socket hang up'), { code: 14 }) }))));
  const f = fake({ enabled: false });
  assert.equal((await handle(msg(at(150)), env, deps(f))).result, 'already_disabled');
}));
test('repeated invocation: ten deliveries of one message, one update in all', () => quiet(async () => {
  let enabled = true; let updates = 0;
  const billing = { getProjectBillingInfo: async () => [{ billingEnabled: enabled }], updateProjectBillingInfo: async () => { updates++; enabled = false; return [{}]; } };
  for (let i = 0; i < 10; i++) await handle(msg(at(150)), env, { billing, ownProject: async () => OWN, now: () => NOW });
  assert.equal(updates, 1);
}));
test('metadata server unreachable: rethrown (never acts without knowing its own project)', () => quiet(async () => {
  const f = fake();
  await assert.rejects(handle(msg(at(150)), env, { billing: f.billing, ownProject: async () => { throw new Error('metadata'); }, now: () => NOW }));
  assert.equal(f.calls.length, 0);
}));
test('the source never re-enables billing: the only billing write sets an EMPTY account', () => {
  const src = fs.readFileSync(require.resolve('./index.js'), 'utf8');
  const writes = src.match(/updateProjectBillingInfo\(\{[^}]*\}[^)]*\)/g) || [];
  assert.equal(writes.length, 1);
  assert.match(writes[0], /billingAccountName: ''/);
  assert.doesNotMatch(src, /billingAccountName:\s*['"`][^'"`]/);
});

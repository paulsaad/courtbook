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

// ------------------------------------------------------------------ WS7 (8 Dec): the cases not yet covered above
test('concurrent invocations (two deliveries at once, both see billing on): both write the SAME empty account; never a re-enable', () => quiet(async () => {
  let enabled = true; const writes = [];
  let release; const gate = new Promise((r) => { release = r; });
  const billing = {
    getProjectBillingInfo: async () => { const seen = enabled; await gate; return [{ billingEnabled: seen }]; },
    updateProjectBillingInfo: async (a) => { writes.push(a.projectBillingInfo.billingAccountName); enabled = false; return [{}]; },
  };
  const d = { billing, ownProject: async () => OWN, now: () => NOW };
  const both = Promise.all([handle(msg(at(150)), env, d), handle(msg(at(150)), env, d)]);
  release(); const r = await both;
  assert.deepEqual(r.map((x) => x.result), ['billing_disabled', 'billing_disabled']);
  assert.deepEqual(writes, ['', '']);           // idempotent at Google: unlinking an unlinked project changes nothing
}));
test('a message for another budget on the same topic (e.g. a budget made later for My First Project): ignored, no Google call', () => quiet(async () => {
  const f = fake();
  const r = await handle(msg(at(10_000), { budgetId: '11111111-2222-4333-8444-555555555555' }), env, deps(f));
  assert.deepEqual([r.action, r.why, f.calls.length], ['ignore', 'other_budget', 0]);
}));
test('a message naming another project in its data never moves the target (Firebase push projects, My First Project, CourtBook)', () => {
  for (const p of ['matchslot-staging', 'matchslot-production', 'project-ffef8a87-d2aa-4660-ab9', 'courtbook-staging']) {
    const d = go(msg(at(150, { projectId: p, project: p, budgetDisplayName: p })));
    assert.equal(d.project, 'matchslot-photo-screening');
  }
});
test('a function deployed in a Firebase project (or any other) can never act, even with a valid message', () => {
  for (const own of ['matchslot-staging', 'matchslot-production', 'project-ffef8a87-d2aa-4660-ab9']) {
    assert.deepEqual([go(msg(at(150)), env, NOW, own).action, go(msg(at(150)), env, NOW, own).why], ['ignore', 'not_own_project']);
  }
});
test('production settings cannot name any project but the screening one', () => {
  for (const t of ['matchslot-staging', 'matchslot-production', 'project-ffef8a87-d2aa-4660-ab9', 'matchslot-photo-screening-2', '']) {
    assert.equal(settings({ ...env, TARGET_PROJECT: t }).why, 'config_target_project');
  }
});
test('a forged but well-formed message (someone able to publish to the topic): the worst it can do is stop screening (fail-safe), never spend or re-enable', () => quiet(async () => {
  const f = fake();
  const r = await handle(msg(at(100)), env, deps(f));
  assert.equal(r.result, 'billing_disabled');
  assert.ok(f.calls.every((c) => c[0] === 'get' || (c[0] === 'update' && c[1].projectBillingInfo.billingAccountName === '')));
}));
test('overspend reported late (cost far above the budget, the previous month inside its 3 late days): still disables', () => {
  const late = go(msg(at(950, { costIntervalStart: '2026-11-01T08:00:00Z' })), env, new Date('2026-12-02T10:00:00Z'));
  assert.equal(late.action, 'disable');
});
test('deploy.sh never prompts and deploys only matchslot-photo-screening with one instance, no public access', () => {
  const src = fs.readFileSync(require.resolve('./deploy.sh'), 'utf8');
  assert.match(src, /CLOUDSDK_CORE_DISABLE_PROMPTS=1/);
  assert.match(src, /^P=matchslot-photo-screening$/m);
  assert.match(src, /--no-allow-unauthenticated/);
  assert.match(src, /--max-instances=1/);
  assert.match(src, /DRY_RUN=\$DRY/);
  assert.doesNotMatch(src, /--allow-unauthenticated(?!\S)/);
});

// ------------------------------------------------------------------ WS17 (8–9 Dec): adversarial re-review
const logs = (t) => { const l = console.log; const out = []; console.log = (s) => out.push(JSON.parse(s)); return t(out).finally(() => { console.log = l; }).then(() => out); };

test('unauthorized or malformed caller: an event with no message, a null, an array, numbers for strings: ignored, no Google call', () => quiet(async () => {
  for (const m of [undefined, null, {}, [], 'x', 42, { attributes: null, data: null }, { attributes: [], data: [] },
                   { attributes: { budgetId: BUDGET, billingAccountId: ACCOUNT, schemaVersion: 1.0 }, data: enc(at(500)) },
                   { attributes: { budgetId: BUDGET, billingAccountId: ACCOUNT, schemaVersion: '1.0' }, data: { costAmount: 500 } }]) {
    const f = fake(); const r = await handle(m, env, deps(f));
    assert.equal(r.action, 'ignore', JSON.stringify(m)); assert.equal(f.calls.length, 0);
  }
}));
test('misconfigured settings: every variant ignores (never acts on a guess) and logs at ERROR so the alert fires', async () => {
  const bad = [{}, { ...env, CUTOFF_MODE: 'Production' }, { ...env, CUTOFF_MODE: '' }, { ...env, DRY_RUN: 'yes' }, { ...env, DRY_RUN: '' },
    { ...env, DRY_RUN: undefined }, { ...env, EXPECTED_BILLING_ACCOUNT: ACCOUNT.toLowerCase() }, { ...env, EXPECTED_BUDGET_ID: BUDGET.toUpperCase() },
    { ...env, EXPECTED_BUDGET_ID: '' }, { ...env, TARGET_PROJECT: 'MATCHSLOT-PHOTO-SCREENING' }, { ...env, RESUME_PERIOD: 'last month' },
    { ...env, CUTOFF_MODE: 'drill', TARGET_PROJECT: 'matchslot-photo-screening', DRILL_BUDGET_AMOUNT: '1', DRILL_CURRENCY: 'SEK' }];
  for (const e of bad) {
    const f = fake();
    const out = await logs(() => handle(msg(at(500)), e, deps(f)));
    assert.equal(out.length, 1); assert.equal(out[0].action, 'ignore', JSON.stringify(e));
    assert.match(out[0].why, /^config_/); assert.equal(out[0].severity, 'ERROR'); assert.equal(f.calls.length, 0);
  }
  // explicit, tolerant only of whitespace and case in the DRY_RUN word
  assert.equal(settings({ ...env, DRY_RUN: ' TRUE ' }).dryRun, true);
  assert.equal(settings({ ...env, TARGET_PROJECT: ' matchslot-photo-screening ' }).ok, true);
});
test('deployed in the wrong project: ignored at ERROR (a person must look)', async () => {
  const out = await logs(() => handle(msg(at(500)), env, deps(fake(), 'matchslot-production')));
  assert.deepEqual([out[0].why, out[0].severity], ['not_own_project', 'ERROR']);
});
test('log severity: disable decisions WARNING, below-budget and foreign budgets INFO, Google errors ERROR', async () => {
  assert.equal((await logs(() => handle(msg(at(150)), env, deps(fake()))))[0].severity, 'WARNING');
  assert.equal((await logs(() => handle(msg(at(10)), env, deps(fake()))))[0].severity, 'INFO');
  assert.equal((await logs(() => handle(msg(at(500), { budgetId: '11111111-2222-4333-8444-555555555555' }), env, deps(fake()))))[0].severity, 'INFO');
  assert.equal((await logs(() => handle(msg(at(150)), env, deps(fake({ updateError: Object.assign(new Error('x'), { code: 7 }) })))))[0].severity, 'ERROR');
  assert.equal((await logs(() => handle(msg(at(150)), env, deps(fake({ getError: Object.assign(new Error('x'), { code: 14 }) }))).catch(() => {})))[0].severity, 'ERROR');
});
test('project locked to its billing account (FAILED_PRECONDITION), or invalid argument: permanent, logged, not retried forever', () => quiet(async () => {
  for (const code of [9, 3]) {
    const f = fake({ updateError: Object.assign(new Error('locked'), { code }) });
    const r = await handle(msg(at(150)), env, deps(f));
    assert.deepEqual([r.result, r.code, f.calls.map((c) => c[0])], ['error_permanent', code, ['get', 'update']]);
  }
}));
test('partial success: the update is accepted but its answer says billing is still on: rethrown (redelivered), logged once at ERROR', async () => {
  const billing = { getProjectBillingInfo: async () => [{ billingEnabled: true }], updateProjectBillingInfo: async () => [{ billingEnabled: true }] };
  let err;
  const out = await logs(() => handle(msg(at(150)), env, { billing, ownProject: async () => OWN, now: () => NOW }).catch((e) => { err = e; }));
  assert.ok(err); assert.equal(out.length, 1); assert.deepEqual([out[0].result, out[0].severity], ['update_not_effective', 'ERROR']);
  // the redelivery reads the state again; once Google reports it off, nothing more is written
  const f = fake({ enabled: false });
  assert.equal((await quiet(() => handle(msg(at(150)), env, deps(f)))).result, 'already_disabled');
});
test('an unknown billing state (empty answer, field missing) is treated as ON: the idempotent unlink is written', () => quiet(async () => {
  for (const answer of [[undefined], [null], [{}], [{ billingAccountName: 'billingAccounts/' + ACCOUNT }]]) {
    const calls = [];
    const billing = { getProjectBillingInfo: async () => answer, updateProjectBillingInfo: async (a) => { calls.push(a); return [{ billingEnabled: false }]; } };
    const r = await handle(msg(at(150)), env, { billing, ownProject: async () => OWN, now: () => NOW });
    assert.equal(r.result, 'billing_disabled'); assert.equal(calls.length, 1); assert.equal(calls[0].projectBillingInfo.billingAccountName, '');
  }
}));
test('dry run, independently: no state of Google and no message ever leads to a write', () => quiet(async () => {
  const dry = { ...env, DRY_RUN: 'true' };
  const states = [[{ billingEnabled: true }], [{ billingEnabled: false }], [{}], [null], [undefined]];
  const costs = [0, 99.99, 100, 150, 1e9, Number.MAX_VALUE];
  for (const s of states) for (const c of costs) {
    let writes = 0;
    const billing = { getProjectBillingInfo: async () => s, updateProjectBillingInfo: async () => { writes++; return [{}]; } };
    const r = await handle(msg(at(c)), dry, { billing, ownProject: async () => OWN, now: () => NOW });
    assert.equal(writes, 0, `${JSON.stringify(s)} ${c}`);
    if (c >= 100) assert.ok(['dry_run_would_disable', 'already_disabled'].includes(r.result));
  }
  // and in the source: the dry-run return comes before the only write
  const src = fs.readFileSync(require.resolve('./index.js'), 'utf8');
  assert.ok(src.indexOf("if (d.dryRun)") > 0 && src.indexOf("if (d.dryRun)") < src.indexOf('updateProjectBillingInfo({'));
}));
test('extremely large and edge values: huge costs disable, overflowing numbers and near-misses are ignored, a 1 MB message is handled fast', () => {
  assert.equal(go(msg(at(Number.MAX_VALUE))).action, 'disable');
  assert.equal(go(msg(at(1e15))).action, 'disable');
  const overflow = enc(JSON.stringify(at(1)).replace('"costAmount":1', '"costAmount":1e400'));   // parses to Infinity
  assert.equal(go({ ...msg(at(1)), data: overflow }).why, 'malformed_amounts');
  assert.equal(go(msg(at(99.99999999))).action, 'none');
  assert.equal(go(msg(at(500, { budgetAmount: 100.0000001 }))).why, 'wrong_budget_amount');
  assert.equal(go(msg(at(500, { budgetAmount: 1e400 }))).why, 'malformed_amounts');          // JSON.stringify(Infinity) is null
  const big = msg({ ...at(150), padding: 'x'.repeat(1_000_000) });
  const t0 = Date.now(); assert.equal(go(big).action, 'disable'); assert.ok(Date.now() - t0 < 1000);
  const notB64 = { ...msg(at(150)), data: 'A'.repeat(2_000_001) + '!' };
  assert.equal(go(notB64).why, 'unreadable');
});
test('stale and out-of-order deliveries: a lower report after a higher one never re-enables; an old period after recovery is ignored', () => quiet(async () => {
  let enabled = true; const seen = [];
  const billing = { getProjectBillingInfo: async () => [{ billingEnabled: enabled }],
                    updateProjectBillingInfo: async (a) => { seen.push(a.projectBillingInfo.billingAccountName); enabled = false; return [{ billingEnabled: false }]; } };
  const d = { billing, ownProject: async () => OWN, now: () => NOW };
  const order = [at(150), at(20), at(120), at(5), at(150)];
  const res = []; for (const m of order) { const r = await handle(msg(m), env, d); res.push(r.result ?? r.action); }
  assert.deepEqual(seen, ['']);
  assert.deepEqual(res, ['billing_disabled', 'none', 'already_disabled', 'none', 'already_disabled']);
  // a report from two months ago, delivered now: ignored
  assert.equal(go(msg(at(900, { costIntervalStart: '2026-10-01T07:00:00Z' }))).why, 'old_period');
  // a period string in another form than Google's (an offset instead of Z): ignored, not guessed
  assert.equal(go(msg(at(900, { costIntervalStart: '2026-12-01T10:00:00+02:00' }))).why, 'unreadable_period');
}));
test('index.js uses no message field to choose the project, the account or the write (source check)', () => {
  const src = fs.readFileSync(require.resolve('./index.js'), 'utf8');
  assert.match(src, /const name = `projects\/\$\{d\.project\}`;/);
  assert.doesNotMatch(src, /message\.(data|attributes)/);
});

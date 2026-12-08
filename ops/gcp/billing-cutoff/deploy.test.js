'use strict';
// node --test. deploy.sh exercised end to end against a STUB gcloud (no Google call, no network): every precondition,
// the dry-run default, and the test-to-armed transition (WS17, 9 Dec). Each case runs in a throwaway git repository
// holding a copy of deploy.sh and one trivial test, so the script's own `node --test` step does not recurse into this file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ACCOUNT = '01ABCD-23EF45-6789AB';
const PHRASE = 'arm billing cut-off on matchslot-photo-screening';
const STUB = `#!/usr/bin/env bash
echo "$*" >> "$STUB_LOG"
a="$*"
case "$a" in
  "config get-value project") echo "\${STUB_PROJECT:-matchslot-photo-screening}";;
  "projects describe matchslot-photo-screening --format=value(projectNumber)") echo 176901117926;;
  "iam service-accounts describe"*) :;;
  "iam service-accounts keys list"*) :;;
  "projects get-iam-policy"*) printf 'roles/billing.projectManager\\nroles/browser\\n';;
  "pubsub topics describe"*) :;;
  "billing projects describe"*) echo "billingAccounts/${ACCOUNT}";;
  "billing budgets describe"*notificationsRule*) echo projects/matchslot-photo-screening/topics/matchslot-budget-alerts;;
  "billing budgets describe"*amount*) printf '100\\tSEK\\n';;
  "functions describe"*) [ -n "\${STUB_DEPLOYED:-}" ] || exit 1; printf '%s' "$STUB_DEPLOYED";;
  "functions deploy"*) :;;
  "functions add-invoker-policy-binding"*) :;;
  *) echo "stub: unexpected gcloud $a" >&2; exit 2;;
esac
`;

function repo({ failingTest = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutoff-deploy-'));
  const g = (...a) => { const r = spawnSync('git', a, { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  g('init', '-q'); g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 't');
  const fn = path.join(dir, 'ops/gcp/billing-cutoff'); fs.mkdirSync(fn, { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'deploy.sh'), path.join(fn, 'deploy.sh'));
  fs.writeFileSync(path.join(fn, 'ok.test.js'), `require('node:test')('ok', () => { ${failingTest ? "throw new Error('no')" : ''} });\n`);
  g('add', '-A'); g('commit', '-qm', 'reviewed');
  const bin = path.join(dir, '.stub'); fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, 'gcloud'), STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, '.git/info/exclude'), '.stub/\n');
  return { dir, fn, bin, sha: g('rev-parse', 'HEAD'), g };
}
function run(r, args, envExtra = {}) {
  const log = path.join(r.bin, 'calls.log'); fs.writeFileSync(log, '');
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;   // else the script's own `node --test` reports to THIS runner and exits 0
  const res = spawnSync('bash', [path.join(r.fn, 'deploy.sh'), ...args], {
    cwd: r.dir, encoding: 'utf8', env: { ...env, PATH: `${r.bin}:${process.env.PATH}`, STUB_LOG: log, ...envExtra } });
  const calls = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return { status: res.status, out: res.stdout + res.stderr, calls, deploy: calls.find((c) => c.startsWith('functions deploy')) };
}
const deployed = (commit, dry) => JSON.stringify({ labels: { 'source-commit': commit }, serviceConfig: { environmentVariables: { DRY_RUN: dry } } });

test('default deployment is a DRY RUN, labelled with the full reviewed commit, and never reads the deployed function', () => {
  const r = repo(); const x = run(r, [r.sha, ACCOUNT]);
  assert.equal(x.status, 0, x.out);
  assert.match(x.deploy, /DRY_RUN=true/); assert.doesNotMatch(x.deploy, /DRY_RUN=false/);
  assert.match(x.deploy, new RegExp(`source-commit=${r.sha}`));
  assert.match(x.deploy, /--project=matchslot-photo-screening /); assert.match(x.deploy, /--no-allow-unauthenticated/);
  assert.ok(!x.calls.some((c) => c.startsWith('functions describe')));
});
test('a short commit id is resolved: the label is the full id', () => {
  const r = repo(); const x = run(r, [r.sha.slice(0, 10), ACCOUNT]);
  assert.equal(x.status, 0, x.out); assert.match(x.deploy, new RegExp(`source-commit=${r.sha}"?$`));
});
test('arming without the exact phrase: refused before any Google call', () => {
  const r = repo();
  for (const args of [[r.sha, ACCOUNT, '--arm'], [r.sha, ACCOUNT, '--arm', PHRASE.toUpperCase()], [r.sha, ACCOUNT, '--arm', PHRASE + ' ']]) {
    const x = run(r, args, { STUB_DEPLOYED: deployed(r.sha, 'true') });
    assert.notEqual(x.status, 0); assert.equal(x.calls.length, 0); assert.match(x.out, /exact phrase/);
  }
});
test('arming with the phrase but nothing deployed yet: refused, nothing deployed', () => {
  const r = repo(); const x = run(r, [r.sha, ACCOUNT, '--arm', PHRASE]);
  assert.notEqual(x.status, 0); assert.equal(x.deploy, undefined); assert.match(x.out, /STOP: (cannot read the deployed function|arming needs)/);
});
test('arming when ANOTHER commit is deployed in dry run: refused (the armed code must be the code whose dry run was seen)', () => {
  const r = repo(); const x = run(r, [r.sha, ACCOUNT, '--arm', PHRASE], { STUB_DEPLOYED: deployed('0'.repeat(40), 'true') });
  assert.notEqual(x.status, 0); assert.equal(x.deploy, undefined);
});
test('arming when this commit is deployed but NOT in dry run (already armed, or a hand-edited setting): refused', () => {
  const r = repo();
  for (const dry of ['false', '', 'TRUE']) {
    const x = run(r, [r.sha, ACCOUNT, '--arm', PHRASE], { STUB_DEPLOYED: deployed(r.sha, dry) });
    assert.notEqual(x.status, 0, dry); assert.equal(x.deploy, undefined);
  }
});
test('arming an unreadable answer from the describe call: refused', () => {
  const r = repo(); const x = run(r, [r.sha, ACCOUNT, '--arm', PHRASE], { STUB_DEPLOYED: 'not json' });
  assert.notEqual(x.status, 0); assert.equal(x.deploy, undefined);
});
test('arming the same commit that is deployed in dry run, with the exact phrase: deploys with DRY_RUN=false', () => {
  const r = repo(); const x = run(r, [r.sha, ACCOUNT, '--arm', PHRASE], { STUB_DEPLOYED: deployed(r.sha, 'true') });
  assert.equal(x.status, 0, x.out); assert.match(x.deploy, /DRY_RUN=false/);
});
test('disarming: the plain command redeploys in dry run, whatever is deployed', () => {
  const r = repo(); const x = run(r, [r.sha, ACCOUNT], { STUB_DEPLOYED: deployed(r.sha, 'false') });
  assert.equal(x.status, 0, x.out); assert.match(x.deploy, /DRY_RUN=true/);
});
test('preconditions: HEAD not the commit, a local change, failing tests, the wrong gcloud project, a bad account id: refused', () => {
  let r = repo(); fs.writeFileSync(path.join(r.dir, 'other.txt'), 'x'); r.g('add', '-A'); r.g('commit', '-qm', 'later');
  let x = run(r, [r.g('rev-parse', 'HEAD~1'), ACCOUNT]); assert.notEqual(x.status, 0); assert.match(x.out, /HEAD is not/);
  x = run(r, ['no-such-commit', ACCOUNT]); assert.notEqual(x.status, 0); assert.match(x.out, /unknown commit/);
  r = repo(); fs.appendFileSync(path.join(r.fn, 'deploy.sh'), '\n'); x = run(r, [r.sha, ACCOUNT]); assert.notEqual(x.status, 0); assert.match(x.out, /local changes/);
  r = repo({ failingTest: true }); x = run(r, [r.sha, ACCOUNT]); assert.notEqual(x.status, 0); assert.match(x.out, /tests fail/);
  r = repo(); x = run(r, [r.sha, ACCOUNT], { STUB_PROJECT: 'matchslot-production' }); assert.notEqual(x.status, 0); assert.equal(x.deploy, undefined);
  r = repo(); x = run(r, [r.sha, '01abcd-23ef45-6789ab']); assert.notEqual(x.status, 0); assert.equal(x.deploy, undefined);
});

// finishRun (web_accept_finish.mjs) without a database: the clean-up is attempted whatever fails around it, and every
// failure is a failed check. Run: node supabase/tests/web_accept_finish.test.mjs
import assert from "node:assert/strict";
import { finishRun } from "./web_accept_finish.mjs";
const nonzero = (o) => (o ? Object.entries(o).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "none" : "-");
const KEYS = ["accounts", "bookings", "payments", "reports"];
const zero = Object.fromEntries(KEYS.map((k) => [k, 0]));
const some = { accounts: 6, bookings: 3, payments: 1, reports: 1 };
function run(over = {}) {
  const got = {}, calls = { cleanup: 0, count: 0 };
  let state = "before";
  const base = {
    retain: () => ({ bookings: ["b1"], payments: ["p1"] }),
    count: () => { calls.count++; return state === "before" ? some : zero; },
    cleanup: () => { calls.cleanup++; state = "after"; },
    need: ["accounts", "bookings"],
    extra: () => [true, ""],
    record: (id, _what, pass, detail) => { got[id] = { pass: !!pass, detail }; },
    nonzero,
  };
  const o = { ...base, ...over(base, () => state, (s) => { state = s; }) };
  const r = finishRun(o);
  return { got, calls, r };
}
let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok    ${name}`); };

t("F1 a normal run: Z0, Zc and Z1 pass; clean-up once", () => {
  const { got, calls } = run(() => ({}));
  assert.deepEqual([got.Z0.pass, got.Zc.pass, got.Z1.pass], [true, true, true]);
  assert.equal(calls.cleanup, 1);
});
t("F2 CONTROL: the count before clean-up throws → clean-up is STILL attempted and completes; Z0 fails; Z1 still checked", () => {
  let first = true;
  const { got, calls } = run((b) => ({ count: (k) => { if (first) { first = false; throw new Error("statement timeout"); } return b.count(k); } }));
  assert.equal(calls.cleanup, 1);
  assert.equal(got.Z0.pass, false); assert.match(got.Z0.detail, /count before clean-up failed: statement timeout/);
  assert.equal(got.Zc.pass, true);
  assert.equal(got.Z1.pass, true);
});
t("F3 keeping the ids throws → clean-up still attempted; Z1 falls back to the account-based count", () => {
  let seen;
  const { got, calls } = run((b) => ({ retain: () => { throw new Error("boom"); }, count: (k) => { seen = k; return b.count(k); } }));
  assert.equal(calls.cleanup, 1);
  assert.deepEqual(seen, {});
  assert.equal(got.Z0.pass, false); assert.equal(got.Z1.pass, true);
});
t("F4 the clean-up itself throws → Zc fails with the reason, and Z1 is still evaluated (and fails: records left)", () => {
  const { got } = run(() => ({ cleanup: () => { throw new Error("deadlock detected"); } }));
  assert.equal(got.Zc.pass, false); assert.match(got.Zc.detail, /deadlock/);
  assert.equal(got.Z1.pass, false); assert.match(got.Z1.detail, /accounts 6/);
});
t("F5 the count after clean-up throws → Z1 fails with the reason, nothing escapes", () => {
  const { got } = run((b, st) => ({ count: (k) => { if (st() === "after") throw new Error("connection lost"); return b.count(k); } }));
  assert.equal(got.Z1.pass, false); assert.match(got.Z1.detail, /count after clean-up failed: connection lost/);
});
t("F6 CONTROL: a payment left after clean-up fails Z1 and is named", () => {
  const { got } = run((b, st) => ({ count: (k) => (st() === "before" ? some : { ...zero, payments: 1 }) }));
  assert.equal(got.Z1.pass, false); assert.match(got.Z1.detail, /payments 1/);
});
t("F7 CONTROL: payment mode not restored (extra check) fails Z1", () => {
  const { got } = run(() => ({ extra: () => [false, "payment mode simulated, expected at_desk"] }));
  assert.equal(got.Z1.pass, false); assert.match(got.Z1.detail, /payment mode simulated/);
});
t("F8 the extra checks throw → Z1 fails, nothing escapes", () => {
  const { got } = run(() => ({ extra: () => { throw new Error("no connection"); } }));
  assert.equal(got.Z1.pass, false); assert.match(got.Z1.detail, /extra checks failed: no connection/);
});
t("F9 CONTROL: Z0 fails when a table the run reached shows nothing before clean-up", () => {
  const { got } = run(() => ({ need: ["accounts", "reports", "games"] }));
  assert.equal(got.Z0.pass, false);
});
console.log(`RESULT: PASS (${n} checks)`);

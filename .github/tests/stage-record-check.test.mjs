// WS2 (10 Dec): the stale stage record check.   node --test .github/tests/stage-record-check.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRecord, derive } from "../scripts/stage-record-check.mjs";

const rec = (stage, run) => parseRecord(`# comment\nstaging=${stage}\n${run == null ? "" : `staging_confirmed_run=${run}\n`}live=0093\n`);
const run = (n, title, conclusion = "success") => ({ run_number: n, display_title: title, conclusion });
const A135 = run(341, "Staging database: apply 0135");

test("candidate 9 reproduced: record at 0122 (anchored on the 0122 apply) while later runs applied 0123–0135 → stale", () => {
  const runs = [run(300, "Staging database: apply 0122"), run(326, "Staging database: apply 0123"), run(327, "Staging database: apply 0124"), A135, run(345, "Staging database: verify")];
  const r = derive(rec("0122", 300), runs);
  assert.equal(r.status, "stale"); assert.equal(r.derived, "0135");
  assert.match(r.reason, /record says staging=0122.*run 341 applied up to 0135 → the database is at 0135/);
});
test("record raised ahead of the database: anchored on the 0135 apply but says 0136 → stale", () => {
  const r = derive(rec("0136", 341), [A135, run(346, "Staging database: apply 0136", "failure")]);
  assert.equal(r.status, "stale"); assert.match(r.reason, /confirming run 341 left staging at 0135/);
});
test("current: the record names the apply that reached its stage, nothing changed since", () => {
  assert.equal(derive(rec("0135", 341), [A135, run(345, "Staging database: verify")]).status, "current");
});
test("failed and cancelled applies do not move the stage", () => {
  assert.equal(derive(rec("0135", 341), [A135, run(346, "Staging database: apply 0136", "failure"), run(347, "Staging database: apply 0136", "cancelled")]).status, "current");
});
test("an undo lowers the stage; a later apply raises it again; an undo can anchor", () => {
  assert.equal(derive(rec("0135", 341), [A135, run(346, "Staging database: undo_0099_0101 0135")]).derived, "0134");
  assert.equal(derive(rec("0135", 341), [A135, run(346, "Staging database: undo_0099_0101 0135"), run(347, "Staging database: apply 0135")]).status, "current");
  assert.equal(derive(rec("0134", 346), [A135, run(346, "Staging database: undo_0099_0101 0135")]).status, "current");
});
test("several numbers in one apply: the highest counts", () => {
  assert.equal(derive(rec("0117", 101), [run(101, "Staging database: apply 0115 0116 0117")]).status, "current");
  assert.equal(derive(rec("0116", 101), [run(101, "Staging database: apply 0115 0116 0117")]).status, "stale");
});
test("untitled successful runs after the anchor: cannot tell (warning), never 'current'", () => {
  const r = derive(rec("0135", 341), [A135, run(346, "Staging database")]);
  assert.equal(r.status, "unknown"); assert.match(r.reason, /after run 341 have no title \(runs 346\)/);
});
test("a stale record is reported even when other runs are untitled", () => {
  assert.equal(derive(rec("0135", 341), [A135, run(346, "Staging database"), run(347, "Staging database: apply 0136")]).status, "stale");
});
test("anchor problems: missing, failed, untitled or a non-apply run → cannot tell", () => {
  assert.equal(derive(rec("0135", 999), [A135]).status, "unknown");
  assert.equal(derive(rec("0135", 341), [run(341, "Staging database: apply 0135", "failure")]).status, "unknown");
  assert.equal(derive(rec("0135", 341), [run(341, "Staging database")]).status, "unknown");
  assert.equal(derive(rec("0135", 345), [A135, run(345, "Staging database: verify")]).status, "unknown");
});
test("malformed records: no stage → stale; no confirmed run → unknown", () => {
  assert.equal(derive(parseRecord("staging=12\n"), []).status, "stale");
  assert.equal(derive(parseRecord("live=0093\n"), []).status, "stale");
  assert.equal(derive(rec("0135"), []).status, "unknown");
});
test("titles from other workflows or lookalikes are not trusted", () => {
  assert.equal(derive(rec("0135", 341), [A135, run(346, "Staging database:apply 0199"), run(347, "Live database: apply 0199")]).status, "unknown");
});

// WS7: ota-order-check.mjs against a throwaway git repository.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const script = resolve(import.meta.dirname, "../scripts/ota-order-check.mjs");
const repo = mkdtempSync(join(tmpdir(), "ota-"));
const g = (...a) => execFileSync("git", a, { cwd: repo }).toString().trim();
g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
const commit = (m) => { writeFileSync(join(repo, "f"), m); g("add", "f"); g("commit", "-qm", m); return g("rev-parse", "HEAD"); };
const c1 = commit("one"), c2 = commit("two");
g("checkout", "-q", "-b", "side", c1); const s1 = commit("side"); g("checkout", "-q", "-");
const run = (groups, head, rt = "0.9.0") => {
  g("checkout", "-q", head);
  const f = join(repo, "list.json"); writeFileSync(f, JSON.stringify({ currentPage: groups }));
  return spawnSync("node", [script, f, rt], { cwd: repo }).status;
};
const up = (sha, at, extra = {}) => ({ group: `g-${at}`, createdAt: at, runtimeVersion: "0.9.0", message: `fix [int@${sha.slice(0, 7)}]`, ...extra });
test("first update for the runtime: allowed", () => assert.equal(run([], c2), 0));
test("a descendant of the published commit: allowed", () => assert.equal(run([up(c1, "2026-12-10")], c2), 0));
test("the same commit again: allowed (warning)", () => assert.equal(run([up(c2, "2026-12-10")], c2), 0));
test("OLDER than the published commit: refused", () => assert.equal(run([up(c2, "2026-12-10")], c1), 1));
test("diverged (another branch): refused", () => assert.equal(run([up(c2, "2026-12-10")], s1), 1));
test("the latest is chosen by time, not list order", () => assert.equal(run([up(c1, "2026-12-09"), up(c2, "2026-12-10")], c1), 1));
test("another runtime's updates don't count", () => assert.equal(run([up(c2, "2026-12-10", { runtimeVersion: "0.8.0" })], c1), 0));
test("a roll-back-to-embedded entry is not 'code'", () => assert.equal(run([up(c2, "2026-12-10", { isRollBackToEmbedded: true })], c1), 0));
test("no commit in the message: refused (cannot tell)", () => assert.equal(run([{ ...up(c1, "2026-12-10"), message: "manual" }], c2), 1));
test("a commit not in this history: refused (cannot tell)", () => assert.equal(run([up("abcdef1234567", "2026-12-10")], c2), 1));
test("unreadable list: refused", () => { g("checkout", "-q", c2); assert.equal(spawnSync("node", [script, "/nonexistent", "0.9.0"], { cwd: repo }).status, 1); });

// WS23 (pilot campaign)
test("a missing or unreadable publication time: refused (the latest cannot be told)", () => {
  assert.equal(run([up(c1, "2026-12-09"), { ...up(c2, "2026-12-10"), createdAt: undefined }], c2), 1);
  assert.equal(run([up(c1, "not a date")], c2), 1);
});
test("times with different offsets are compared as instants, not as text", () =>
  // c1 at 10 Dec 00:30+03:00 (= 9 Dec 21:30Z) sorts AFTER c2 at 9 Dec 22:00Z as text, but is earlier: the latest is c2,
  // so publishing c1 (older) is refused; a text sort would have allowed it
  assert.equal(run([up(c1, "2026-12-10T00:30:00+03:00"), up(c2, "2026-12-09T22:00:00Z")], c1), 1));
test("a misleading message (says a newer version) changes nothing: only the commit counts", () =>
  assert.equal(run([{ ...up(c2, "2026-12-10"), message: "0.9.9 hotfix newest [main@" + c2.slice(0, 7) + "]" }], c1), 1));

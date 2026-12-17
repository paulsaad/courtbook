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

// 17 Dec (update #76): the order is decided without any time, against the shape eas update:list --json really has
// (eas-json-shapes.test.sh): no createdAt, and the message continues after our "[branch@sha7]"
const real = (sha, extra = {}) => ({ branch: "staging", message: `"0.9.0 s9 [int@${sha.slice(0, 7)}]" (2 hours ago by paul)`, runtimeVersion: "0.9.0",
  isRollBackToEmbedded: false, group: `g-${sha.slice(0, 7)}`, platforms: "android, ios", ...extra });
test("#76: the real list shape (no time, text after the commit), a descendant of the published commit: allowed", () =>
  assert.equal(run([real(c1)], c2), 0));
test("#76: the real list shape, this commit OLDER than the published one: refused", () =>
  assert.equal(run([real(c2)], c1), 1));
test("no time is needed or read: list order cannot let older code through (newer listed second, older listed first)", () => {
  assert.equal(run([real(c1), real(c2)], c1), 1);
  assert.equal(run([real(c2), real(c1)], c1), 1);
  assert.equal(run([real(c1), real(c2)], c2), 0);
});
test("one published update on another branch (diverged), even if older: refused", () =>
  assert.equal(run([real(c1), real(s1)], c2), 1));
test("an entry that names no commit (e.g. a republished rollback): refused, the order cannot be told", () =>
  assert.equal(run([real(c1), { ...real(c1), message: '"Rollback to g-x" (1 hour ago by paul)', group: "g-r" }], c2), 1));
test("a misleading message (says a newer version) changes nothing: only the commit counts", () =>
  assert.equal(run([{ ...up(c2, "2026-12-10"), message: "0.9.9 hotfix newest [main@" + c2.slice(0, 7) + "]" }], c1), 1));

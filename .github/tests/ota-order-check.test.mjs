// WS7: ota-order-check.mjs against a throwaway git repository, on the shapes Expo really returns (17 Dec night, run #76):
//   update:list --branch --json: eas-cli 28.5.0 getUpdateGroupDescriptionsWithBranch: no createdAt, message reformatted
//   update:view <group> --json:  the update fragment (run #74's real `eas update --json` output, same function)
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const script = resolve(import.meta.dirname, "../scripts/ota-order-check.mjs");
const repo = mkdtempSync(join(tmpdir(), "ota-"));
const g = (...a) => execFileSync("git", a, { cwd: repo }).toString().trim();
g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
const commit = (m) => { writeFileSync(join(repo, "f"), m); g("add", "f"); g("commit", "-qm", m); return g("rev-parse", "HEAD"); };
const c1 = commit("one"), c2 = commit("two");
g("checkout", "-q", "-b", "side", c1); const s1 = commit("side"); g("checkout", "-q", "-");

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
/** One published group: its list entry (as update:list formats it) and its view (one update per platform). */
const pub = (sha, at, o = {}) => {
  const group = o.group ?? uuid();
  const raw = o.message ?? `0.9.0 fix [int/pilot-26nov-staging@${sha.slice(0, 7)}]`;
  const listEntry = { branch: "staging", message: `"${raw}" (2 hours ago by paul)`, runtimeVersion: o.runtime ?? "0.9.0",
    isRollBackToEmbedded: o.embedded ?? false, group, platforms: "ios" };
  const update = (platform) => ({ id: uuid(), createdAt: at, group, branch: "staging", message: raw, runtimeVersion: o.runtime ?? "0.9.0",
    platform, manifestPermalink: "https://u.expo.dev/update/x", isRollBackToEmbedded: o.embedded ?? false,
    gitCommitHash: o.hash === undefined ? sha : o.hash, assetMapUrl: null, sourceMapUrl: null });
  return { listEntry, view: o.view ?? [update("ios")] };
};
const run = (pubs, head, rt = "0.9.0", { skipView, listShape, platforms } = {}) => {
  g("checkout", "-q", head);
  const d = mkdtempSync(join(tmpdir(), "otav-")); const views = join(d, "views"); mkdirSync(views);
  const list = listShape ?? { name: "staging", id: "br", currentPage: pubs.map((p) => p.listEntry) };
  writeFileSync(join(d, "list.json"), JSON.stringify(list));
  for (const p of pubs) if (p.listEntry.group !== skipView) writeFileSync(join(views, `${p.listEntry.group.toLowerCase()}.json`), JSON.stringify(p.view));
  const r = spawnSync("node", [script, join(d, "list.json"), rt, views, ...(platforms ? [platforms] : [])], { cwd: repo, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  return { code: r.status, out: r.stdout + r.stderr };
};
const code = (...a) => run(...a).code;

// the genuine case of run #76: c6 published (two groups, one per platform), R10 contains it
test("run #76's case: the published groups have no createdAt in the list; the views give it; a descendant is allowed", () => {
  const r = run([pub(c1, "2026-12-17T19:04:26.396Z"), pub(c1, "2026-12-17T19:05:27.312Z")], c2);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /contains the latest update's commit/);
});
test("the old script's input (list only, no views) can no longer pass silently: a missing view refuses", () => {
  const p = pub(c1, "2026-12-17T19:04:26.396Z");
  assert.equal(code([p], c2, "0.9.0", { skipView: p.listEntry.group }), 1);
});
test("first update for the runtime: allowed", () => assert.equal(code([], c2), 0));
test("the same commit again: allowed (warning)", () => assert.equal(code([pub(c2, "2026-12-10T00:00:00Z")], c2), 0));
test("OLDER than the published commit: refused", () => assert.equal(code([pub(c2, "2026-12-10T00:00:00Z")], c1), 1));
test("diverged (another branch): refused", () => assert.equal(code([pub(c2, "2026-12-10T00:00:00Z")], s1), 1));
test("the latest is chosen by the views' times, not the list order", () => {
  assert.equal(code([pub(c1, "2026-12-09T00:00:00Z"), pub(c2, "2026-12-10T00:00:00Z")], c1), 1);
  assert.equal(code([pub(c2, "2026-12-10T00:00:00Z"), pub(c1, "2026-12-09T00:00:00Z")], c1), 1);
});
test("times with different offsets are compared as instants", () =>
  assert.equal(code([pub(c1, "2026-12-10T00:30:00+03:00"), pub(c2, "2026-12-09T22:00:00Z")], c1), 1));
test("another runtime's updates don't count", () => assert.equal(code([pub(c2, "2026-12-10T00:00:00Z", { runtime: "0.8.0" })], c1), 0));
test("a roll-back-to-embedded group is not 'code'", () => assert.equal(code([pub(c2, "2026-12-10T00:00:00Z", { embedded: true })], c1), 0));
test("a rollback republish (message without a commit) is judged by Expo's recorded commit", () => {
  // c2 republished last (its message names no commit; Expo still records c2): s1 (diverged from c2) may not publish;
  // c2 itself may (same commit)
  const rb = pub(c2, "2026-12-11T00:00:00Z", { message: "Rollback to 1cbbca40" });
  assert.equal(code([pub(c1, "2026-12-10T00:00:00Z"), rb], s1), 1);
  assert.equal(code([pub(c1, "2026-12-10T00:00:00Z"), rb], c2), 0);
});
test("a missing or unreadable publication time in a view: refused", () => {
  const a = pub(c1, "2026-12-09T00:00:00Z"); a.view[0].createdAt = undefined;
  assert.equal(code([a], c2), 1);
  assert.equal(code([pub(c1, "not a date")], c2), 1);
});
test("no commit at all (no hash, no '@sha]'): refused", () => assert.equal(code([pub(c1, "2026-12-10T00:00:00Z", { hash: null, message: "manual" })], c2), 1));
test("Expo's hash and the message disagree: refused", () => assert.equal(code([pub(c1, "2026-12-10T00:00:00Z", { message: `x [int@${c2.slice(0, 7)}]` })], c2), 1));
test("message only (no hash), as before: still works", () => assert.equal(code([pub(c1, "2026-12-10T00:00:00Z", { hash: null })], c2), 0));
test("a misleading message cannot hide the recorded commit", () =>
  assert.equal(code([pub(c2, "2026-12-10T00:00:00Z", { message: "0.9.9 newest" })], c1), 1));
// Paul (17 Dec night): the check reads the FINAL, workflow-generated reference ("<note> [<branch>@<sha7>]", appended last
// by the publish step), even when the update's description contains another reference before it
test("a description with another reference: the final workflow reference is the one read (Expo's hash present)", () =>
  assert.equal(code([pub(c1, "2026-12-10T00:00:00Z", { message: `see [main@${c2.slice(0, 7)}] notes [int/pilot-26nov-staging@${c1.slice(0, 7)}]` })], c2), 0));
test("a description with another reference: the final workflow reference is the one read (no hash)", () => {
  // the earlier reference names c2; reading it would make c1 look older than the published update and refuse
  const p = pub(c1, "2026-12-10T00:00:00Z", { hash: null, message: `revert of [int/pilot-26nov-staging@${c2.slice(0, 7)}] [int/pilot-26nov-staging@${c1.slice(0, 7)}]` });
  assert.equal(code([p], c1), 0);
  // and the other way round: the final reference names c2, so publishing c1 (older) is refused
  const q = pub(c2, "2026-12-10T00:00:00Z", { hash: null, message: `follows [int/pilot-26nov-staging@${c1.slice(0, 7)}] [int/pilot-26nov-staging@${c2.slice(0, 7)}]` });
  assert.equal(code([q], c1), 1);
});
test("the publish step appends the workflow reference last, after any description", () => {
  const wf = readFileSync(resolve(import.meta.dirname, "../workflows/mobile-update.yml"), "utf8");
  assert.match(wf, /msg="\$\{MESSAGE:-\$\(git log -1 --pretty=%s\)\} \[\$\{GITHUB_REF_NAME\}@\$\{GITHUB_SHA::7\}\]"/);
});
test("a commit not in this history: refused", () => assert.equal(code([pub("abcdef1234567890abcdef1234567890abcdef12", "2026-12-10T00:00:00Z")], c2), 1));
test("a view that lists another group's update, or another runtime: refused", () => {
  const a = pub(c1, "2026-12-10T00:00:00Z"); a.view[0].group = uuid(); assert.equal(code([a], c2), 1);
  const b = pub(c1, "2026-12-10T00:00:00Z"); b.view[0].runtimeVersion = "0.8.0"; assert.equal(code([b], c2), 1);
});
test("an empty view, or two different commits in one group: refused", () => {
  assert.equal(code([pub(c1, "2026-12-10T00:00:00Z", { view: [] })], c2), 1);
  const a = pub(c1, "2026-12-10T00:00:00Z"); a.view.push({ ...a.view[0], id: uuid(), platform: "android", gitCommitHash: c2, message: "m" });
  assert.equal(code([a], c2), 1);
});
test("two different commits at the same latest instant: refused", () =>
  assert.equal(code([pub(c1, "2026-12-10T00:00:00Z"), pub(c2, "2026-12-10T00:00:00Z")], c2), 1));
test("a list group ID that is not a UUID: refused (never used in a command)", () => {
  const p = pub(c1, "2026-12-10T00:00:00Z", { group: "$(touch x)" });
  assert.equal(code([p], c2, "0.9.0", { skipView: p.listEntry.group }), 1);
});
test("unreadable list, or an unexpected shape: refused", () => {
  g("checkout", "-q", c2);
  assert.equal(spawnSync("node", [script, "/nonexistent", "0.9.0", "/nonexistent"], { cwd: repo }).status, 1);
  assert.equal(code([], c2, "0.9.0", { listShape: { currentPage: "x" } }), 1);
});
test("--groups prints only this runtime's code groups, as UUIDs; refuses a bad ID", () => {
  const d = mkdtempSync(join(tmpdir(), "otag-")); const f = join(d, "l.json");
  const a = pub(c1, "2026-12-10T00:00:00Z"), b = pub(c1, "2026-12-10T00:00:00Z", { runtime: "0.8.0" }), e = pub(c1, "2026-12-10T00:00:00Z", { embedded: true });
  writeFileSync(f, JSON.stringify({ currentPage: [a.listEntry, b.listEntry, e.listEntry] }));
  const r = spawnSync("node", [script, "--groups", f, "0.9.0"], { encoding: "utf8" });
  assert.equal(r.status, 0); assert.equal(r.stdout.trim(), a.listEntry.group);
  writeFileSync(f, JSON.stringify({ currentPage: [{ ...a.listEntry, group: "a b" }] }));
  assert.equal(spawnSync("node", [script, "--groups", f, "0.9.0"]).status, 1);
});
test("the workflow fetches each group's view and passes them to the check", () => {
  const wf = readFileSync(resolve(import.meta.dirname, "../workflows/mobile-update.yml"), "utf8");
  const i = wf.indexOf("ota-order-check.mjs --groups");
  assert.ok(i > 0 && wf.indexOf('eas update:view "$g" --json', i) > i);
  assert.ok(wf.indexOf('ota-order-check.mjs "$RUNNER_TEMP/updates.json" "$rv" "$views"', i) > i);
  assert.ok(wf.indexOf("ota-order-check.mjs", i) < wf.indexOf("- name: Publish"));
});

// 18 Dec (WS18): one group per platform; a run may publish one platform only, so each platform has its own latest
const onePlatform = (sha, at, platform) => {
  const p = pub(sha, at);
  p.view = p.view.map((u) => ({ ...u, platform }));
  return p;
};
test("partial publication: iOS is at a newer commit than Android; Android alone from the older commit is allowed", () => {
  const pubs = [onePlatform(c1, "2026-12-09T00:00:00Z", "android"), onePlatform(c2, "2026-12-10T00:00:00Z", "ios")];
  const r = run(pubs, c1, "0.9.0", { platforms: "android" });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /Order \(android\)|already the latest/);
  assert.equal(code(pubs, c1, "0.9.0", { platforms: "ios" }), 1);    // iOS would go back
  assert.equal(code(pubs, c1, "0.9.0", { platforms: "all" }), 1);    // so would "all"
  assert.equal(code(pubs, c2, "0.9.0", { platforms: "all" }), 0);
});
test("a platform with no update yet is its first, even when the other platform has one", () => {
  const r = run([onePlatform(c2, "2026-12-10T00:00:00Z", "ios")], c1, "0.9.0", { platforms: "android" });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /android: no earlier update/);
});
test("each platform is judged by its own latest time, not the group's other platform", () => {
  const both = pub(c2, "2026-12-10T00:00:00Z");
  both.view = [{ ...both.view[0], platform: "ios" }, { ...both.view[0], id: uuid(), platform: "android", createdAt: "2026-12-10T00:00:05Z" }];
  const rollback = onePlatform(c1, "2026-12-11T00:00:00Z", "android");   // Android rolled back to c1 later
  assert.equal(code([both, rollback], c1, "0.9.0", { platforms: "android" }), 0);
  assert.equal(code([both, rollback], c1, "0.9.0", { platforms: "ios" }), 1);
});
test("the rollback target of each published platform is printed (the group live before this update)", () => {
  const a = onePlatform(c1, "2026-12-09T00:00:00Z", "android"), i = onePlatform(c1, "2026-12-09T00:00:01Z", "ios");
  const r = run([a, i], c2);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, new RegExp(`Rollback ios: rollback target = group ${i.listEntry.group}`));
  assert.match(r.out, new RegExp(`Rollback android: rollback target = group ${a.listEntry.group}`));
});
test("an unknown platform list or an update with no known platform refuses", () => {
  assert.equal(code([pub(c1, "2026-12-09T00:00:00Z")], c2, "0.9.0", { platforms: "web" }), 1);
  assert.equal(code([onePlatform(c1, "2026-12-09T00:00:00Z", "windows")], c2), 1);
});

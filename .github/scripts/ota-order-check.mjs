#!/usr/bin/env node
// WS7 (11 Dec): an update never replaces a NEWER one by accident. Before `eas update` publishes, the latest update on
// this channel for the same runtime is found, and this workflow's commit must CONTAIN that update's commit
// (git merge-base --is-ancestor). Older or diverged code is refused: going back is the explicit rollback action, never
// a publish. Anything that cannot be told refuses too.
//
// 17 Dec night (run #76, the first publish after an existing update): the real Expo answers, eas-cli 28.5.0
// (build/update/utils.js, build/update/queries.js), are NOT what the first version assumed:
//   eas update:list --branch B --json  → {name, id, currentPage: [{branch, message, runtimeVersion, isRollBackToEmbedded,
//        rolloutPercentage, codeSigningKey, group, platforms}]}. NO createdAt, and `message` is reformatted as
//        "\"<message, cut at 512>\" (<time ago> by <actor>)", so it neither ends with the commit nor gives a time.
//   eas update:view <group> --json     → [{id, createdAt (ISO), group, branch, message (raw), runtimeVersion, platform,
//        manifestPermalink, isRollBackToEmbedded, gitCommitHash (40 hex), assetMapUrl, sourceMapUrl}] (one per platform),
//        the same fragment `eas update --json` prints (run #74's real output: createdAt "2026-12-17T19:04:26.396Z",
//        message "… [int/pilot-26nov-staging@9597dba]", gitCommitHash "9597dba432a6…").
// So: the list says WHICH groups exist for this runtime (any order; never trusted for time or commit); each group's own
// view gives its publication time and its commit. The same rules as before, on data Expo really returns:
//   - the latest is decided by publication time as an instant (every candidate's time must be readable);
//   - its commit is gitCommitHash, and when the message names one too ("…@sha]"), the two must agree;
//   - a group that names no commit at all, or two commits, or that its view does not confirm, refuses;
//   - two different commits published at the same instant refuse (the latest cannot be told).
//
//   node ota-order-check.mjs --groups <update-list.json> <runtime>          prints the candidate group IDs (UUIDs only)
//   node ota-order-check.mjs <update-list.json> <runtime> <views dir> [platforms]
//        <views dir>/<group>.json = that group's view; platforms = "all" (default), "ios", "android" or "ios android"
// 18 Dec (WS18, per platform): every update is one group per platform and a run may publish one platform only (or fail
// after the first), so the platforms' latest updates can differ. Each platform being published is checked against ITS
// OWN latest update (by that update's own time); a platform with none yet is its first. For each one the script prints
// the rollback target (the group now live for it), and writes the same lines to the run summary when there is one.
// Exit 0: first update for this runtime, the same commit, or a descendant. Exit 1: refused (reason printed).
import { readFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{40}$/;
const refuse = (m) => { console.log(`::error::${m} Nothing was published.`); process.exit(1); };
const readJson = (f, what) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return refuse(`${what} could not be read.`); } };

/** The groups of this runtime that carry code (not a roll back to the built-in code), from update:list. */
export function candidateGroups(list, runtime) {
  const groups = Array.isArray(list?.currentPage) ? list.currentPage : Array.isArray(list) ? list : null;
  if (!groups) return { error: "The channel's update list has an unexpected shape." };
  const mine = groups.filter((g) => g && g.runtimeVersion === runtime && g.isRollBackToEmbedded !== true);
  if (mine.some((g) => typeof g.group !== "string" || !UUID.test(g.group))) {
    return { error: `An update for runtime ${runtime} on this channel has no valid group ID; the latest one cannot be told.` };
  }
  return { groups: [...new Set(mine.map((g) => g.group.toLowerCase()))] };
}

/** One group's publication time and commit, from its own update:view answer; or the reason it cannot be told. */
export function groupFacts(group, runtime, view) {
  const updates = Array.isArray(view) ? view : Array.isArray(view?.updates) ? view.updates : null;
  if (!updates || updates.length === 0) return { error: `The update group ${group} could not be confirmed (its view is empty or unreadable).` };
  let at = null; const commits = [];
  for (const u of updates) {
    if (!u || String(u.group).toLowerCase() !== group) return { error: `The view of group ${group} lists another group's update.` };
    if (u.runtimeVersion !== runtime) return { error: `The view of group ${group} is not for runtime ${runtime}.` };
    const t = Date.parse(String(u.createdAt ?? ""));
    if (!Number.isFinite(t)) return { error: `An update of group ${group} has no readable publication time; the latest one cannot be told.` };
    at = at === null ? t : Math.max(at, t);
    const full = typeof u.gitCommitHash === "string" && SHA.test(u.gitCommitHash) ? u.gitCommitHash.toLowerCase() : null;
    const short = /@([0-9a-f]{7,40})\]\s*$/.exec(String(u.message ?? ""))?.[1]?.toLowerCase() ?? null;
    if (full && short && !full.startsWith(short)) return { error: `Group ${group} names two different commits (${short} in its message, ${full.slice(0, 7)} recorded by Expo).` };
    const c = full ?? short;
    if (!c) return { error: `The update group ${group} does not say which commit it came from.` };
    commits.push(c);
  }
  // a short and a full form of one commit are the same commit; anything else is two
  const longest = commits.reduce((a, b) => (b.length > a.length ? b : a));
  if (commits.some((c) => !longest.startsWith(c))) return { error: `The update group ${group} names more than one commit.` };
  return { group, at, commit: longest };
}

/** Each platform's update in a group (already confirmed by groupFacts): its own time and commit. */
export function platformFacts(group, view) {
  const updates = Array.isArray(view) ? view : Array.isArray(view?.updates) ? view.updates : [];
  const out = [];
  for (const u of updates) {
    const platform = String(u?.platform ?? "");
    if (platform !== "ios" && platform !== "android") return { error: `An update of group ${group} names no known platform ("${platform.slice(0, 20)}").` };
    const full = typeof u.gitCommitHash === "string" && SHA.test(u.gitCommitHash) ? u.gitCommitHash.toLowerCase() : null;
    const short = /@([0-9a-f]{7,40})\]\s*$/.exec(String(u.message ?? ""))?.[1]?.toLowerCase() ?? null;
    out.push({ group, platform, at: Date.parse(String(u.createdAt)), commit: full ?? short });
  }
  return { facts: out };
}

/** Which platforms this run publishes. */
export function platformsOf(arg) {
  const a = String(arg ?? "all").trim();
  if (a === "" || a === "all") return ["ios", "android"];
  const ps = a.split(/[\s,]+/);
  if (ps.some((p) => p !== "ios" && p !== "android")) return null;
  return [...new Set(ps)];
}

/** The latest group by publication time; two different commits at the same latest instant cannot be told apart. */
export function latestOf(facts) {
  const sorted = [...facts].sort((a, b) => b.at - a.at);
  const top = sorted[0];
  const clash = sorted.some((f) => f.at === top.at && !(f.commit.startsWith(top.commit) || top.commit.startsWith(f.commit)));
  if (clash) return { error: "Two different commits were published at the same instant; the latest one cannot be told." };
  return { latest: top };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args[0] === "--groups") {
    const [, file, runtime] = args;
    if (!file || !runtime) refuse("usage: ota-order-check.mjs --groups <update-list.json> <runtime>.");
    const c = candidateGroups(readJson(file, "The channel's update list"), runtime);
    if (c.error) refuse(c.error);
    for (const g of c.groups) console.log(g);
    process.exit(0);
  }
  const [file, runtime, views] = args;
  if (!file || !runtime || !views) refuse("usage: ota-order-check.mjs <update-list.json> <runtime> <views dir>.");
  const c = candidateGroups(readJson(file, "The channel's update list"), runtime);
  if (c.error) refuse(c.error);
  if (!c.groups.length) { console.log(`No earlier update for runtime ${runtime} on this channel: first one.`); process.exit(0); }
  const platforms = platformsOf(args[3]);
  if (!platforms) refuse(`Unknown platform list "${String(args[3]).slice(0, 30)}" (all, ios, android).`);
  const perPlatform = [];
  for (const g of c.groups) {
    const view = readJson(join(views, `${g}.json`), `The view of update group ${g}`);
    const f = groupFacts(g, runtime, view);   // the whole group must be readable and name one commit
    if (f.error) refuse(f.error);
    const p = platformFacts(g, view);
    if (p.error) refuse(p.error);
    perPlatform.push(...p.facts);
  }
  const git = (...a) => { try { return execFileSync("git", a, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return null; } };
  const head = git("rev-parse", "HEAD");
  const summary = [];
  for (const platform of platforms) {
    const mine = perPlatform.filter((f) => f.platform === platform);
    if (!mine.length) { console.log(`${platform}: no earlier update for runtime ${runtime} on this channel: first one.`); summary.push(`${platform}: first update for runtime ${runtime}; rollback = the built-in code.`); continue; }
    const l = latestOf(mine);
    if (l.error) refuse(`${platform}: ${l.error}`);
    const latest = l.latest;
    const published = git("rev-parse", "--verify", "--quiet", `${latest.commit}^{commit}`);
    if (!published) refuse(`${platform}: the latest update's commit ${latest.commit.slice(0, 7)} is not in this repository's history here (shallow checkout or another repository).`);
    if (published === head) {
      console.log(`::warning::${platform}: this commit is already the latest update for runtime ${runtime} (group ${latest.group}); publishing it again changes nothing.`);
    } else if (git("merge-base", "--is-ancestor", published, "HEAD") === null) {
      refuse(`${platform}: this commit does not contain the latest update's commit ${published.slice(0, 7)} (group ${latest.group}): publishing would replace newer code with older or diverged code. To go back, use the rollback action.`);
    } else {
      console.log(`Order (${platform}): this commit contains the latest update's commit ${published.slice(0, 7)} (group ${latest.group}, published ${new Date(latest.at).toISOString()}) for runtime ${runtime}.`);
    }
    summary.push(`${platform}: rollback target = group ${latest.group} (commit ${published.slice(0, 7)}, published ${new Date(latest.at).toISOString()}).`);
  }
  for (const line of summary) console.log(`Rollback ${line}`);
  if (process.env.GITHUB_STEP_SUMMARY) { try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Before this update\n${summary.map((l) => `- ${l}`).join("\n")}\n`); } catch { /* the summary is a convenience */ } }
}

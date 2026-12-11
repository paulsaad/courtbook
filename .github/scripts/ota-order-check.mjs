#!/usr/bin/env node
// WS7 (11 Dec): an update never replaces a NEWER one by accident. Before `eas update` publishes, the latest update on
// this channel for the same runtime is found (eas update:list --json; our publish message ends "[branch@sha7]"), and
// this workflow's commit must CONTAIN that commit (git merge-base --is-ancestor). Older or diverged code is refused:
// going back is the explicit rollback action, never a publish. Anything that cannot be told (no commit in the message,
// a commit not in this repository's history) refuses too.
//   node ota-order-check.mjs <update-list.json> <runtime version>
// Exit 0: first update for this runtime, the same commit, or a descendant. Exit 1: refused (reason printed).
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const [file, runtime] = process.argv.slice(2);
const refuse = (m) => { console.log(`::error::${m} Nothing was published.`); process.exit(1); };
let list;
try { list = JSON.parse(readFileSync(file, "utf8")); } catch { refuse("The channel's update list could not be read."); }
const groups = Array.isArray(list?.currentPage) ? list.currentPage : Array.isArray(list) ? list : null;
if (!groups) refuse("The channel's update list has an unexpected shape.");
const mine = groups.filter((g) => g && g.runtimeVersion === runtime && !g.isRollBackToEmbedded);
// WS23 (pilot campaign): "latest" is decided by the publication time as an instant; an entry whose time cannot be read
// makes the order unknowable, so nothing is published (a string sort would have put it last and hidden it)
if (mine.some((g) => !Number.isFinite(Date.parse(String(g.createdAt ?? ""))))) refuse(`An update for runtime ${runtime} on this channel has no readable publication time; the latest one cannot be told.`);
mine.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
if (!mine.length) { console.log(`No earlier update for runtime ${runtime} on this channel: first one.`); process.exit(0); }
const latest = mine[0];
const m = /@([0-9a-f]{7,40})\]\s*$/.exec(String(latest.message ?? ""));
if (!m) refuse(`The latest update for runtime ${runtime} (group ${latest.group}) does not say which commit it came from.`);
const git = (...a) => { try { return execFileSync("git", a, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return null; } };
const published = git("rev-parse", "--verify", "--quiet", `${m[1]}^{commit}`);
if (!published) refuse(`The latest update's commit ${m[1]} is not in this repository's history here (shallow checkout or another repository).`);
const head = git("rev-parse", "HEAD");
if (published === head) { console.log(`::warning::This commit is already the latest update for runtime ${runtime} (group ${latest.group}); publishing it again changes nothing.`); process.exit(0); }
if (git("merge-base", "--is-ancestor", published, "HEAD") === null) {
  refuse(`This commit does not contain the latest update's commit ${published.slice(0, 7)} (group ${latest.group}): publishing would replace newer code with older or diverged code. To go back, use the rollback action.`);
}
console.log(`Order: this commit contains the latest update's commit ${published.slice(0, 7)} for runtime ${runtime}.`);

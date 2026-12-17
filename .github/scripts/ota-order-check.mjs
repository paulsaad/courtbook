#!/usr/bin/env node
// WS7 (11 Dec): an update never replaces a NEWER one by accident. Before `eas update` publishes, the updates on this
// channel for the same runtime are listed (eas update:list --json; our publish message carries "[branch@sha7]"), and
// this workflow's commit must CONTAIN each of their commits (git merge-base --is-ancestor; 17 Dec: no time needed). Older or diverged code is refused:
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
// 17 Dec (update #76): `eas update:list --json` has no createdAt (the time is only inside the message, as "(2 hours ago
// by …)"; see eas-json-shapes.test.sh), and the message ends with that text, not with "]". The previous check needed a
// readable time on every entry, so it refused every update after the first one for a runtime. The order is now decided
// WITHOUT any time: this commit must CONTAIN the commit of EVERY update published for this runtime on this channel.
// The latest one is among them, whichever it is, so newer code is never replaced by older or diverged code. Anything
// that cannot be told (an entry naming no commit of ours, a commit not in this history) still refuses.
if (!mine.length) { console.log(`No earlier update for runtime ${runtime} on this channel: first one.`); process.exit(0); }
const git = (...a) => { try { return execFileSync("git", a, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return null; } };
const head = git("rev-parse", "HEAD");
const seen = new Map();
for (const g of mine) {
  // our publish message: "<note> [<branch>@<sha7>]"; update:list may add text after it ("(2 hours ago by …)")
  const m = /\[[^\]\s@]+@([0-9a-f]{7,40})\]/.exec(String(g.message ?? ""));
  if (!m) refuse(`An update for runtime ${runtime} (group ${g.group}) does not say which commit it came from; the order cannot be told.`);
  const published = git("rev-parse", "--verify", "--quiet", `${m[1]}^{commit}`);
  if (!published) refuse(`The commit ${m[1]} of an update for runtime ${runtime} (group ${g.group}) is not in this repository's history here (shallow checkout or another repository).`);
  if (published !== head && git("merge-base", "--is-ancestor", published, "HEAD") === null) {
    refuse(`This commit does not contain the commit ${published.slice(0, 7)} of a published update for runtime ${runtime} (group ${g.group}): publishing would replace newer code with older or diverged code. To go back, use the rollback action.`);
  }
  seen.set(published, g.group);
}
if (seen.has(head) && seen.size === 1) { console.log(`::warning::This commit is already the published update for runtime ${runtime} (group ${seen.get(head)}); publishing it again changes nothing.`); process.exit(0); }
console.log(`Order: this commit contains the commit of every update published for runtime ${runtime} on this channel (${seen.size}: ${[...seen.keys()].map((c) => c.slice(0, 7)).join(", ")}).`);

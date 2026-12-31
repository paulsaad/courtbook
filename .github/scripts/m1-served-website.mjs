// M1 restrict preflight, website half (PR #292 §8.1; Paul, 6 Dec: "the restriction preflight must verify the website
// actually serving traffic, not merely a historical release record"). Applies nothing; exits 1 unless:
//   W1  the environment's public address answers /api/health/m1 with HTTP 200 and {"m1":"switched"}, three times,
//       10 s apart, each with a fresh query string and no-cache headers (a cached or flapping answer cannot pass);
//   W2  every answer names the same 40-character deployed commit (one deployment is serving, not a mix);
//   W3  that commit CONTAINS the switch commit (git merge-base --is-ancestor), so the served build has every staff and
//       admin page switched to the 0125 functions, not just the route.
// Inputs (environment): WEB (https origin, required), SWITCH_SHA (the reviewed switch commit, 40 hex, required),
// BYPASS (Vercel deployment-protection bypass, optional). Prints every answer it got.
import { execFileSync } from "node:child_process";

const WEB = (process.env.WEB ?? "").replace(/\/+$/, "");
const SWITCH = process.env.SWITCH_SHA ?? "";
const BYPASS = process.env.BYPASS ?? "";
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const GAP_MS = Number(process.env.GAP_MS ?? 10_000);

const fail = (msg) => { console.log(`::error::M1 served-website check: ${msg}. Nothing was applied.`); process.exit(1); };
const LOCAL_TEST = process.env.M1_SERVED_LOCAL_TEST === "1" && /^http:\/\/127\.0\.0\.1:\d+$/.test(WEB);   // the test harness only
if (!/^https:\/\/[a-z0-9.-]+$/.test(WEB) && !LOCAL_TEST) fail(`WEB must be an https origin, got '${WEB}'`);
if (!/^[0-9a-f]{40}$/.test(SWITCH)) fail("SWITCH_SHA must be the full 40-character switch commit");

const commits = [];
for (let i = 1; i <= ROUNDS; i++) {
  const url = `${WEB}/api/health/m1?n=${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let status, body;
  try {
    const r = await fetch(url, {
      headers: { "cache-control": "no-cache", pragma: "no-cache", ...(BYPASS ? { "x-vercel-protection-bypass": BYPASS } : {}) },
      redirect: "manual",
    });
    status = r.status;
    body = await r.text();
  } catch (e) { fail(`round ${i}: no answer from ${WEB} (${e.message})`); }
  console.log(`round ${i}: HTTP ${status} ${body.slice(0, 200)}`);
  if (status !== 200) fail(`round ${i}: HTTP ${status}; a website from before the switch has no /api/health/m1`);
  let j;
  try { j = JSON.parse(body); } catch { fail(`round ${i}: the answer is not JSON`); }
  if (j.m1 !== "switched") fail(`round ${i}: m1 is '${j.m1}', not 'switched'`);
  if (!/^[0-9a-f]{40}$/.test(j.commit ?? "")) fail(`round ${i}: the served build reports no commit`);
  commits.push(j.commit);
  if (i < ROUNDS) await new Promise((r) => setTimeout(r, GAP_MS));
}
if (new Set(commits).size !== 1) fail(`the served commit changed between rounds (${[...new Set(commits)].join(", ")}): a deployment is in progress`);
const served = commits[0];

const git = (...a) => execFileSync("git", a, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
const have = (c) => { try { git("cat-file", "-e", `${c}^{commit}`); return true; } catch { return false; } };
try {
  if (!have(served) || !have(SWITCH)) {
    if (git("rev-parse", "--is-shallow-repository") === "true") git("fetch", "--quiet", "--filter=blob:none", "--unshallow", "origin");
    git("fetch", "--quiet", "--filter=blob:none", "origin", served, SWITCH);
  }
} catch (e) { fail(`could not fetch the served commit ${served} or the switch commit (${String(e.stderr ?? e.message).trim()})`); }
try { execFileSync("git", ["merge-base", "--is-ancestor", SWITCH, served]); }
catch { fail(`the served commit ${served} does not contain the switch commit ${SWITCH}`); }
console.log(`ok: ${WEB} serves ${served}, which contains the switch ${SWITCH}`);

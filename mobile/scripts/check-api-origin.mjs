#!/usr/bin/env node
/**
 * Production readiness of the website APIs the app itself calls (review of #193, 3 Dec). The live app sends account
 * deletion (Sign in with Apple revocation) and profile-photo uploads and removals to its website origin
 * (lib/appleDeletionNative.ts DELETION_SERVER; lib/playerPhoto.ts PHOTO_SERVER is the same map). Before a build is
 * distributed, each route must answer at that origin as the deployed MatchSlot API: present, refusing a request
 * without a valid session, in JSON. The legal-page gate does not check any of this (it checks pages, and only once a
 * screen links to them).
 *
 * The probe sends an invalid bearer token ("Authorization: Bearer probe.not-a-token") and no body: every route judges
 * the token first and refuses with 401 before doing anything, so nothing is read, created or removed. No redirect is
 * followed (a redirect means the wrong origin or a protection page). Each route has a bounded time (10 s, request and body
 * together); a route that does not answer in time is a failure, so the build step cannot hang.
 *
 * What a pass proves, and what it does not: the route is deployed at the app's origin, reachable, and refuses an
 * invalid token with the API's own 401 JSON before acting. It does NOT prove that an authenticated request succeeds
 * (a valid session, the database functions, Apple's revocation call, storage). Those stay covered by the
 * authenticated staging acceptance tests (Main's staging scripts and the device checklist), which this does not
 * replace.
 *
 * Usage: node scripts/check-api-origin.mjs --app live|pilot|staging [--mode fail|warn] [--base https://…] [--payments on] [--capture on]
 *   live:    fail (default) on any problem.   staging: warn only (the staging host may be protected or redeploying).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

/** The routes the app calls, and what "ready" means for each when probed with an invalid token. */
export const ROUTES = [
  { method: "POST", path: "/api/account/apple-delete", what: "account deletion with Sign in with Apple revocation",
    notReady: { 503: "deployed but not configured (APPLE_* and DELETION_INTENT_SECRET are not set)" } },
  { method: "POST", path: "/api/account/apple-delete/intent", what: "Apple deletion intent (first step of the same flow)",
    notReady: { 503: "deployed but not configured (APPLE_* and DELETION_INTENT_SECRET are not set)" } },
  { method: "POST", path: "/api/player-photo", what: "profile photo upload", notReady: {} },
  { method: "DELETE", path: "/api/player-photo", what: "profile photo removal", notReady: {} },
];

/**
 * The booking-fee payment API (M12, #199). Same origin as above for MatchSlot builds (lib/feePayment.ts
 * PAYMENT_SERVER_BY_APP: live → https://matchslot.app). A deployment with payments off answers 503
 * payments_not_configured before judging the token. Probed for every build; a failure only with --payments on (a
 * build that turns payments on), otherwise reported for information, so a payments-off build is never blocked by it.
 */
export const PAYMENT_ROUTES = [
  { method: "POST", path: "/api/native/pay/start", what: "booking-fee payment start",
    notReady: { 503: "deployed, but payments are off on this deployment (payments_not_configured)" } },
  { method: "POST", path: "/api/native/pay/status", what: "booking-fee payment status",
    notReady: { 503: "deployed, but payments are off on this deployment (payments_not_configured)" } },
];

/**
 * Apple token capture (0112, #204). Off until Apple capture is activated (EXPO_PUBLIC_APPLE_TOKEN_CAPTURE=1 in the build
 * and the server's APPLE_TOKEN_KEY). Probed for every build; a failure only with --capture on, otherwise information.
 */
export const CAPTURE_ROUTES = [
  { method: "POST", path: "/api/account/apple-token", what: "Sign in with Apple token capture",
    notReady: { 503: "deployed, but capture is off on this deployment (not_configured)" } },
];

/** The website origin per app, read from the app's own source (the one place it is defined). */
export function originsFromSource(src = readFileSync(join(here, "../lib/appleDeletionNative.ts"), "utf8")) {
  const block = src.match(/DELETION_SERVER[^=]*=\s*\{([\s\S]*?)\};/);
  if (!block) throw new Error("DELETION_SERVER not found in lib/appleDeletionNative.ts");
  const get = (k) => block[1].match(new RegExp(`${k}:\\s*"([^"]+)"`))?.[1];
  return { live: get("production"), staging: get("staging") };
}

/** One answer → a problem string, or null when the route is ready. Pure, for the node tests. */
export function judge(route, origin, res) {
  const where = `${route.method} ${origin}${route.path} (${route.what})`;
  if (res.error) return `${where}: no answer (${res.error})`;
  if (res.status >= 300 && res.status < 400) return `${where}: redirected (${res.status}${res.location ? ` → ${res.location}` : ""}); the app's origin must serve the API itself`;
  if (route.notReady[res.status]) return `${where}: ${res.status} — ${route.notReady[res.status]}`;
  if (res.status === 404) return `${where}: 404 — the route is not deployed at this origin`;
  if (!/^application\/json\b/i.test(res.contentType ?? "")) return `${where}: ${res.status} answered with ${res.contentType || "no content type"}, not the API's JSON (a protection or error page?)`;
  if (res.status !== 401) return `${where}: ${res.status} to an invalid token — expected 401 (the route must refuse before acting)`;
  if (typeof res.body?.error !== "string") return `${where}: 401 without the API's { error } body`;
  return null;
}

export const TIMEOUT_MS = 10_000;

export async function probe(origin, fetchImpl = fetch, timeoutMs = TIMEOUT_MS, routes = ROUTES) {
  const problems = [];
  for (const route of routes) {
    let res;
    const ac = new AbortController();
    let timer;
    // The signal aborts a real fetch (request and body); the race also bounds a fetch that ignores the signal.
    const late = new Promise((_, reject) => { timer = setTimeout(() => { ac.abort(); reject(new Error(`timed out after ${timeoutMs} ms`)); }, timeoutMs); });
    try {
      res = await Promise.race([late, (async () => {
        const r = await fetchImpl(`${origin}${route.path}`, { method: route.method, redirect: "manual", signal: ac.signal, headers: { Authorization: "Bearer probe.not-a-token" } });
        const contentType = r.headers.get("content-type") ?? "";
        const body = /json/i.test(contentType) ? await r.json().catch(() => null) : null;
        return { status: r.status, contentType, body, location: r.headers.get("location") };
      })()]);
    } catch (e) {
      res = { error: e?.message ?? String(e) };
    } finally {
      clearTimeout(timer);
    }
    const p = judge(route, origin, res);
    if (p) problems.push(p);
  }
  return problems;
}

async function main() {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const app = arg("--app") ?? "live";
  const mode = arg("--mode") ?? (app === "staging" ? "warn" : "fail");
  // pilot = the live database and website, distributed through Google Play closed testing
  const origin = arg("--base") ?? originsFromSource()[app === "pilot" ? "live" : app];
  if (!origin) { console.error(`No origin for app "${app}"`); process.exit(1); }
  const payments = arg("--payments") === "on";
  const problems = await probe(origin);
  const payProblems = await probe(origin, fetch, TIMEOUT_MS, PAYMENT_ROUTES);
  const capture = arg("--capture") === "on";
  const captureProblems = await probe(origin, fetch, TIMEOUT_MS, CAPTURE_ROUTES);
  // payments and capture: blocking only for a build that turns them on; otherwise information
  const blocking = [...problems, ...(payments ? payProblems : []), ...(capture ? captureProblems : [])];
  if (!payments) for (const p of payProblems) console.log(`info (payments off in this build): ${p}`);
  if (!capture) for (const p of captureProblems) console.log(`info (Apple capture off in this build): ${p}`);
  if (!blocking.length) {
    const n = ROUTES.length + (payments ? PAYMENT_ROUTES.length : 0) + (capture ? CAPTURE_ROUTES.length : 0);
    console.log(`PASS ${app}: ${n} API routes answer at ${origin} as the deployed API`);
    return;
  }
  for (const p of blocking) console.log(mode === "warn" ? `::warning::${p}` : `FAIL ${p}`);
  if (mode !== "warn") process.exit(1);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

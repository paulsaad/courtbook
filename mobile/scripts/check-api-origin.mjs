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
 * Usage: node scripts/check-api-origin.mjs --app live|pilot|staging [--base https://…] [--mode fail|warn]
 *          [--env-file <eas env:pull file> --profile <eas.json profile> --platform ios|android]
 *          [--payments on] [--capture on] [--apple-deletion on]
 *   The routes of every feature on in the build are required (fail, the default, for every app since 4 Dec);
 *   routes of features that are off are reported for information. The build workflow passes the build's own
 *   environment, profile and platform, so a feature switched on cannot skip its readiness check.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Every website API route the app calls, the feature that makes the app call it, and what "ready" means when probed
 * with an invalid token. A route is REQUIRED for a build when its feature is on in that build (FEATURES below); a
 * required route that is not ready fails the build step. A route whose feature is off is still probed and reported
 * for information, since the installed app never calls it.
 */
export const ALL_ROUTES = [
  { feature: "photos", method: "POST", path: "/api/player-photo", what: "profile photo upload", notReady: {} },
  { feature: "photos", method: "DELETE", path: "/api/player-photo", what: "profile photo removal", notReady: {} },
  { feature: "appleDeletion", method: "POST", path: "/api/account/apple-delete/intent", what: "Apple deletion intent (first step)",
    notReady: { 503: "deployed but not configured (APPLE_* and DELETION_INTENT_SECRET are not set)" } },
  { feature: "appleDeletion", method: "POST", path: "/api/account/apple-delete", what: "account deletion with Sign in with Apple revocation",
    notReady: { 503: "deployed but not configured (APPLE_* and DELETION_INTENT_SECRET are not set)" } },
  { feature: "payments", method: "POST", path: "/api/native/pay/start", what: "booking-fee payment start",
    notReady: { 503: "deployed, but payments are off on this deployment (payments_not_configured)" } },
  { feature: "payments", method: "POST", path: "/api/native/pay/status", what: "booking-fee payment status",
    notReady: { 503: "deployed, but payments are off on this deployment (payments_not_configured)" } },
  // WS9 (24 Dec): the dedicated deletion code (lib/deletionCode.ts), only in a build with EXPO_PUBLIC_DELETION_CODE=1
  { feature: "deletionCode", method: "POST", path: "/api/account/deletion-code", what: "account deletion code request", notReady: { 503: "deployed but not configured (no key or sender)" } },
  { feature: "deletionCode", method: "POST", path: "/api/account/close-with-code", what: "account deletion with the deletion code", notReady: { 503: "deployed but not configured" } },
  { feature: "capture", method: "POST", path: "/api/account/apple-token", what: "Sign in with Apple token capture",
    notReady: { 503: "deployed, but capture is off on this deployment (not_configured)" } },
];

/**
 * When each feature is on in a build. The switches are the ones the app reads (lib/payments.ts, lib/appleDeletion.ts,
 * lib/appleTokenCapture.ts): exactly "1", and Apple features only on iOS. Photos have no switch: every build with
 * #194 calls the photo routes (uploads may be paused by the server, which still answers).
 */
export const FEATURES = {
  photos: { always: true },
  appleDeletion: { flag: "EXPO_PUBLIC_APPLE_DELETION", platforms: ["ios"] },
  payments: { flag: "EXPO_PUBLIC_FEE_PAYMENTS" },
  capture: { flag: "EXPO_PUBLIC_APPLE_TOKEN_CAPTURE", platforms: ["ios"] },
  deletionCode: { flag: "EXPO_PUBLIC_DELETION_CODE" },
};

/** The features on for a build: its environment (EAS environment merged with the profile's env) and platform. */
export function enabledFeatures(env, platform) {
  const on = new Set();
  for (const [name, f] of Object.entries(FEATURES)) {
    if (f.platforms && platform && !f.platforms.includes(platform)) continue;
    if (f.always || env[f.flag] === "1") on.add(name);
  }
  return on;
}

/** KEY=value lines (as eas env:pull writes them); quotes removed; nothing else interpreted. */
export function parseEnvFile(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

/** Kept for the tests and for manual runs: the routes of one feature. */
export const ROUTES = ALL_ROUTES.filter((r) => r.feature === "photos" || r.feature === "appleDeletion");
export const PAYMENT_ROUTES = ALL_ROUTES.filter((r) => r.feature === "payments");
export const CAPTURE_ROUTES = ALL_ROUTES.filter((r) => r.feature === "capture");

/** The website origin per app, read from the app's own source (lib/apiOrigins.ts, the one place it is defined). */
export function originsFromSource(src = readFileSync(join(here, "../lib/apiOrigins.ts"), "utf8")) {
  const block = src.match(/API_ORIGIN[^=]*=\s*\{([\s\S]*?)\};/);
  if (!block) throw new Error("API_ORIGIN not found in lib/apiOrigins.ts");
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
  const mode = arg("--mode") ?? "fail";   // 4 Dec: staging is reachable; a required route that is not ready fails the step
  // pilot = the live database and website, distributed through Google Play closed testing
  const origin = arg("--base") ?? originsFromSource()[app === "pilot" ? "live" : app === "closedtest" ? "staging" : app];
  if (!origin) { console.error(`No origin for app "${app}"`); process.exit(1); }
  // The build's effective configuration: the EAS environment it builds with (--env-file, as `eas env:pull` writes it)
  // and the build profile's own env from eas.json (--profile), which EAS applies on top. Manual runs may name features.
  let env = {};
  const envFile = arg("--env-file");
  if (envFile) env = { ...env, ...parseEnvFile(readFileSync(envFile, "utf8")) };
  const profile = arg("--profile");
  if (profile) {
    const eas = JSON.parse(readFileSync(join(here, "../eas.json"), "utf8"));
    if (!eas.build?.[profile]) { console.error(`No build profile "${profile}" in eas.json`); process.exit(1); }
    env = { ...env, ...(eas.build[profile].env ?? {}) };
  }
  const platform = arg("--platform");
  if (platform && platform !== "ios" && platform !== "android") { console.error(`--platform must be ios or android`); process.exit(1); }
  if ((envFile || profile) && !platform) { console.error("--platform is required with --env-file or --profile"); process.exit(1); }
  const on = enabledFeatures(env, platform);
  for (const [flagArg, name] of [["--payments", "payments"], ["--capture", "capture"], ["--apple-deletion", "appleDeletion"], ["--deletion-code", "deletionCode"]]) {
    if (arg(flagArg) === "on") on.add(name);
  }
  console.log(`Features on in this build: ${[...on].sort().join(", ") || "none"} (${platform ?? "any platform"})`);
  const problems = [];
  for (const route of ALL_ROUTES) {
    const [p] = await probe(origin, fetch, TIMEOUT_MS, [route]);
    if (!p) continue;
    if (on.has(route.feature)) problems.push(p);
    else console.log(`info (${route.feature} off in this build): ${p}`);
  }
  if (!problems.length) {
    console.log(`PASS ${app}: every route of the features on (${ALL_ROUTES.filter((r) => on.has(r.feature)).length}) answers at ${origin} as the deployed API`);
    return;
  }
  for (const p of problems) console.log(mode === "warn" ? `::warning::${p}` : `FAIL ${p}`);
  if (mode !== "warn") process.exit(1);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

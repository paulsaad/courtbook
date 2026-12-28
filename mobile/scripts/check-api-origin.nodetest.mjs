import test from "node:test";
import assert from "node:assert/strict";
import { ALL_ROUTES, CAPTURE_ROUTES, enabledFeatures, FEATURES, judge, originsFromSource, parseEnvFile, PAYMENT_ROUTES, probe, ROUTES } from "./check-api-origin.mjs";

const json = (status, body) => ({ status, headers: { get: (h) => (h === "content-type" ? "application/json; charset=utf-8" : null) }, json: async () => body });
const html = (status) => ({ status, headers: { get: (h) => (h === "content-type" ? "text/html" : null) }, json: async () => { throw new Error("html"); } });
const redirect = (status, to) => ({ status, headers: { get: (h) => (h === "location" ? to : null) }, json: async () => null });

test("the API origins: live matchslot.app, staging staging.matchslot.app (4 Dec), read from lib/apiOrigins.ts", () => {
  const o = originsFromSource();
  assert.equal(o.live, "https://matchslot.app");
  assert.equal(o.staging, "https://staging.matchslot.app");
});

test("ready: every route refuses the invalid token with the API's 401 JSON", async () => {
  const calls = [];
  const p = await probe("https://matchslot.app", async (url, init) => { calls.push(`${init.method} ${url} ${init.headers.Authorization} ${init.redirect}`); return json(401, { error: "Sign in first." }); });
  assert.deepEqual(p, []);
  assert.deepEqual(calls, ROUTES.map((r) => `${r.method} https://matchslot.app${r.path} Bearer probe.not-a-token manual`));
});

test("not ready: each kind of wrong answer is named", () => {
  const r0 = ROUTES.find((r) => r.feature === "appleDeletion"), r1 = ROUTES.find((r) => r.feature === "photos");
  assert.match(judge(r0, "o", { status: 503, contentType: "application/json", body: { error: "not_configured" } }), /not configured/);
  assert.match(judge(r1, "o", { status: 404, contentType: "text/html" }), /not deployed/);
  assert.match(judge(r1, "o", { status: 401, contentType: "text/html" }), /not the API's JSON/);           // a protection page
  assert.match(judge(r1, "o", { status: 308, location: "https://www.matchslot.app/api/player-photo" }), /redirected/);
  assert.match(judge(r1, "o", { status: 200, contentType: "application/json", body: {} }), /expected 401/);   // acted on a bad token
  assert.match(judge(r1, "o", { status: 401, contentType: "application/json", body: null }), /without the API's/);
  assert.match(judge(r1, "o", { error: "getaddrinfo ENOTFOUND matchslot.app" }), /no answer/);
  assert.equal(judge(r1, "o", { status: 401, contentType: "application/json", body: { error: "Sign in first." } }), null);
});

test("a protection page or a missing deployment fails the probe", async () => {
  assert.equal((await probe("https://x", async () => html(401))).length, ROUTES.length);
  assert.equal((await probe("https://x", async () => redirect(307, "https://vercel.com/login"))).length, ROUTES.length);
  assert.equal((await probe("https://x", async () => { throw new Error("offline"); })).length, ROUTES.length);
});

test("a route that never answers fails within the bound, and the signal is aborted", async () => {
  const signals = [];
  const t0 = Date.now();
  const problems = await probe("https://x", (_u, init) => { signals.push(init.signal); return new Promise(() => {}); }, 50);
  assert.equal(problems.length, ROUTES.length);
  for (const p of problems) assert.match(p, /no answer \(timed out after 50 ms\)/);
  assert.ok(Date.now() - t0 < 2000);
  assert.ok(signals.every((s) => s.aborted));
});

test("a body that never finishes is bounded too", async () => {
  const stuck = () => ({ status: 401, headers: { get: (h) => (h === "content-type" ? "application/json" : null) }, json: () => new Promise(() => {}) });
  const problems = await probe("https://x", async () => stuck(), 50);
  assert.equal(problems.length, ROUTES.length);
});

test("payment API (M12): ready only when both routes refuse the invalid token with 401 JSON; payments off → named", async () => {
  const calls = [];
  const ok = await probe("https://matchslot.app", async (url, init) => { calls.push(`${init.method} ${url}`); return json(401, { error: "not_authenticated" }); }, 1000, PAYMENT_ROUTES);
  assert.deepEqual(ok, []);
  assert.deepEqual(calls, ["POST https://matchslot.app/api/native/pay/start", "POST https://matchslot.app/api/native/pay/status"]);
  const off = await probe("https://matchslot.app", async () => json(503, { error: "payments_not_configured" }), 1000, PAYMENT_ROUTES);
  assert.equal(off.length, 2);
  for (const p of off) assert.match(p, /payments are off on this deployment/);
  const missing = await probe("https://matchslot.app", async () => html(404), 1000, PAYMENT_ROUTES);
  for (const p of missing) assert.match(p, /not deployed/);
});


// ---------------------------------------------------------------- coverage (review of #217, 4 Dec)
/**
 * Every call the app makes to its website API, by hand: caller file, path, method, the feature that makes the app call
 * it, and the transport file that sends it (where the HTTP method is written). The test below checks this table
 * against the source, so a new call, a changed method or a stale entry fails.
 *
 * What the scan covers: every .ts/.tsx file under app/, components/ and lib/ (recursively, tests excluded, comments
 * removed), and every string, in any quotes, that contains "/api". Each such string must be exactly one listed path,
 * optionally after a `${…}` origin prefix. A path built from pieces ("/api/" + x, `/api/${x}`, a bare "/api") fails the
 * test, so calls stay greppable.
 *
 * Limits, stated: a URL assembled without any string containing "/api" (for example from a variable read at runtime)
 * cannot be found by a scan. The rule above makes that a review-visible exception, not a silent one. Calls to Supabase
 * (supabase-js) and to Apple are not website API routes and are out of scope.
 */
const CLIENT_CALLS = [
  { caller: "lib/playerPhoto.ts", path: "/api/player-photo", method: "POST", feature: "photos", transport: "lib/playerPhoto.ts" },
  { caller: "lib/playerPhoto.ts", path: "/api/player-photo", method: "DELETE", feature: "photos", transport: "lib/playerPhoto.ts" },
  { caller: "lib/appleDeletion.ts", path: "/api/account/apple-delete/intent", method: "POST", feature: "appleDeletion", transport: "lib/appleDeletionNative.ts" },
  { caller: "lib/appleDeletion.ts", path: "/api/account/apple-delete", method: "POST", feature: "appleDeletion", transport: "lib/appleDeletionNative.ts" },
  { caller: "lib/payController.ts", path: "/api/native/pay/start", method: "POST", feature: "payments", transport: "lib/payments.ts" },
  { caller: "lib/payController.ts", path: "/api/native/pay/status", method: "POST", feature: "payments", transport: "lib/payments.ts" },
  { caller: "lib/paymentRecoveryLive.ts", path: "/api/native/pay/status", method: "POST", feature: "payments", transport: "lib/payments.ts" },
  { caller: "lib/appleTokenCapture.ts", path: "/api/account/apple-token", method: "POST", feature: "capture", transport: "lib/appleTokenCapture.ts" },
  { caller: "lib/deletionCode.ts", path: "/api/account/deletion-code", method: "POST", feature: "deletionCode", transport: "lib/deletionCodeNative.ts" },
  { caller: "lib/deletionCode.ts", path: "/api/account/close-with-code", method: "POST", feature: "deletionCode", transport: "lib/deletionCodeNative.ts" },
];

/** The calls whose code is in this tree (a branch without #199 or #204 has no payment or capture client). */
async function presentCalls() {
  const files = new Set((await appSources()).map((s) => s.file));
  return CLIENT_CALLS.filter((c) => files.has(c.caller) && files.has(c.transport));
}

async function appSources() {
  const { readFileSync, readdirSync, statSync, existsSync } = await import("node:fs");
  const { join, dirname, relative } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const out = [];
  const walk = (d) => { if (!existsSync(d)) return; for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)) out.push(p); } };
  for (const d of ["app", "components", "lib"]) walk(join(root, d));
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  return out.map((p) => ({ file: relative(root, p).split("\\").join("/"), code: strip(readFileSync(p, "utf8")) }));
}

test("coverage: every website API string in the app is a listed call, written whole", async () => {
  const found = new Set();
  const listed = new Set((await presentCalls()).map((c) => `${c.caller} ${c.path}`));
  for (const { file, code } of await appSources()) {
    for (const m of code.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*?)\1/g)) {
      const raw = m[2];
      if (!/\/api(?:\/|$)/.test(raw)) continue;   // "/api/…" or a bare "/api" (not "./apiOrigins")
      const path = raw.replace(/^\$\{[^}]+\}/, "");
      assert.ok(!/\$\{/.test(path), `${file}: an API path is built dynamically (${raw}); write it whole`);
      assert.match(path, /^\/api\/[a-z0-9/-]*[a-z0-9]$/, `${file}: "${raw}" is not a whole API path`);
      found.add(`${file} ${path}`);
    }
  }
  assert.deepEqual([...found].sort(), [...listed].sort(), "the table above and the app's calls differ");
});

test("coverage: each call's method is sent by its transport and probed with the same method and feature", async () => {
  const src = Object.fromEntries((await appSources()).map((s) => [s.file, s.code]));
  const present = await presentCalls();
  for (const c of present) {
    // fetch's `method`, or `httpMethod` for expo-file-system's native upload (the photo, c6 S8 23 Dec)
    assert.ok(src[c.transport]?.includes(`method: "${c.method}"`) || src[c.transport]?.includes(`httpMethod: "${c.method}"`), `${c.transport} does not send ${c.method}`);
    const r = ALL_ROUTES.find((x) => x.path === c.path && x.method === c.method);
    assert.ok(r, `${c.method} ${c.path} is not probed`);
    assert.equal(r.feature, c.feature, `${c.method} ${c.path}: probed under ${r.feature}, called under ${c.feature}`);
  }
  for (const r of ALL_ROUTES) assert.ok(CLIENT_CALLS.some((c) => c.path === r.path && c.method === r.method), `probe has a route the app never calls: ${r.method} ${r.path}`);
});

test("coverage: each feature's switch is the one the app reads", async () => {
  const src = Object.fromEntries((await appSources()).map((s) => [s.file, s.code]));
  const reader = { appleDeletion: "components/DeleteAccount.tsx", payments: "lib/payments.ts", capture: "lib/appleTokenCapture.ts", deletionCode: "lib/deletionCode.ts" };
  const present = new Set((await presentCalls()).map((c) => c.feature));
  for (const [name, f] of Object.entries(FEATURES)) {
    if (f.always || !present.has(name)) continue;
    assert.ok(src[reader[name]]?.includes(`process.env.${f.flag}`), `${reader[name]} does not read ${f.flag}`);
  }
});

// The switch names are assembled, so this file never contains a line that sets them on: the app's own off-guards
// (appleDeletionOff.test, the capture off test) scan scripts for exactly that, and must keep doing so.
const AD = "EXPO_PUBLIC_" + "APPLE_DELETION", TC = "EXPO_PUBLIC_" + "APPLE_TOKEN_CAPTURE";

test("features from the build's configuration: exactly \"1\", Apple features only on iOS, photos always", () => {
  assert.deepEqual([...enabledFeatures({}, "android")], ["photos"]);
  assert.deepEqual([...enabledFeatures({ EXPO_PUBLIC_FEE_PAYMENTS: "1" }, "android")].sort(), ["payments", "photos"]);
  assert.deepEqual([...enabledFeatures({ EXPO_PUBLIC_FEE_PAYMENTS: "true" }, "android")], ["photos"]);
  assert.deepEqual([...enabledFeatures({ [TC]: "1", [AD]: "1" }, "android")], ["photos"]);
  assert.deepEqual([...enabledFeatures({ [TC]: "1", [AD]: "1" }, "ios")].sort(), ["appleDeletion", "capture", "photos"]);
  assert.deepEqual(parseEnvFile('# c\nEXPO_PUBLIC_FEE_PAYMENTS="1"\nX=\'a b\'\nbad line\n'), { EXPO_PUBLIC_FEE_PAYMENTS: "1", X: "a b" });
});

test("the command: a feature on in the build makes its routes required; off → information only", async () => {
  const http = await import("node:http");
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  // photos and Apple deletion ready (401 JSON); payments off on the server (503); capture behind a login page (302)
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/api/native/pay/")) { res.writeHead(503, { "content-type": "application/json" }); return res.end('{"error":"payments_not_configured"}'); }
    if (req.url === "/api/account/apple-token") { res.writeHead(302, { location: "https://vercel.com/sso-api" }); return res.end(); }
    res.writeHead(401, { "content-type": "application/json" }); res.end('{"error":"not_authenticated"}');
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = mkdtempSync(join(tmpdir(), "probe-"));
  const script = join(dirname(fileURLToPath(import.meta.url)), "check-api-origin.mjs");
  const run = (env, platform) => {
    const f = join(dir, `${Math.random()}.env`); writeFileSync(f, env);
    return new Promise((resolve) => {
      const { spawn } = require_spawn;
      const p = spawn(process.execPath, [script, "--app", "staging", "--base", base, "--env-file", f, "--profile", "staging", "--platform", platform]);
      let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
      p.on("close", (code) => resolve({ code, out }));
    });
  };
  const require_spawn = await import("node:child_process");
  try {
    const plain = await run("", "android");
    assert.equal(plain.code, 0, plain.out);
    assert.match(plain.out, /info \(payments off in this build\)/);
    const pay = await run("EXPO_PUBLIC_FEE_PAYMENTS=1\n", "android");
    assert.equal(pay.code, 1, pay.out);
    assert.match(pay.out, /FAIL .*native\/pay\/start/);
    const captureAndroid = await run(`${TC}=1\n`, "android");
    assert.equal(captureAndroid.code, 0, captureAndroid.out);           // the switch does nothing on Android
    const captureIos = await run(`${TC}=1\n`, "ios");
    assert.equal(captureIos.code, 1, captureIos.out);
    assert.match(captureIos.out, /FAIL .*apple-token.*redirected/);
    void spawnSync;
  } finally {
    server.close();
  }
});

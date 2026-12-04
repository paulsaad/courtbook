import test from "node:test";
import assert from "node:assert/strict";
import { judge, originsFromSource, PAYMENT_ROUTES, probe, ROUTES } from "./check-api-origin.mjs";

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
  const r0 = ROUTES[0], r1 = ROUTES[1];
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

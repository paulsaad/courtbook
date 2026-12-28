// 0175 (closed accounts read nothing), seen in Chrome on the real website: a player asks for deletion while a page is
// open; every page then leads to /account-pending; "Keep my account" brings everything back; a closed account is signed
// out; another player notices nothing. Needs the gate live in the local API (start.sh registers it at 0175 and later).
//   A1  before: the player's pages open                 A5  "Keep my account" returns to the profile, pages open again
//   A2  requested: every page leads to /account-pending A6  a closed account ends signed out on /account-closed
//   A3  a page already open: its next action leads there A7  another player: unaffected throughout
//   A4  the page itself: no loop, no failed-page text, 360 px wide without sideways scrolling
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const psql = (process.env.PSQL ?? "psql").split(" ");
function q(sql) {
  const r = spawnSync(psql[0], [...psql.slice(1), "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout.trim();
}
let fails = 0, oks = 0;
const ok = (m) => { oks++; console.log(`ok   ${m}`); };
const bad = (m, d) => { fails++; console.log(`FAIL ${m}${d ? `\n     ${d}` : ""}`); };
const check = (cond, m, d) => (cond ? ok(m) : bad(m, d));
async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "e2e-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const X = "e2e00000-0000-4000-8000-000000000175", P = "e2e00000-0000-4000-8000-000000000002";
q(`insert into auth.users (id, email) values ('${X}', 'pending@e2e.test') on conflict do nothing`);
q(`update profiles set name = 'Pending Tester', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${X}'`);
const PAGES = ["/", "/courts", "/bookings", "/matches", "/messages", "/profile", "/notifications"];
const settled = { waitUntil: "networkidle" };
const pathOf = (pg) => new URL(pg.url()).pathname;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
let page;
async function visit(pg) {
  const out = {};
  for (const p of PAGES) { await pg.goto(WEB + p, settled); await pg.waitForTimeout(300); out[p] = pathOf(pg); }
  return out;
}
const j = JSON.stringify;
try {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  await ctx.addCookies(await sessionCookies(X));
  page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const octx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  await octx.addCookies(await sessionCookies(P));
  const other = await octx.newPage(); other.setDefaultTimeout(15000);
  const before = await visit(page), otherBefore = await visit(other);
  check(!Object.values(before).some((u) => u.startsWith("/account-") || u === "/login"), "A1 before the request the player's pages open", j(before));
  console.log(`     ${j(before)}`);

  await page.goto(`${WEB}/`, settled);   // the home page, which shows this player's own things
  q(`select set_config('request.jwt.claim.sub', '${X}', false), request_account_deletion('web')`);
  const open = await ctx.newPage(); open.setDefaultTimeout(15000);
  const during = await visit(open);
  check(PAGES.every((p) => during[p] === "/account-pending"), "A2 after the request every page leads to /account-pending", j(during));
  // a tap on a link of the page that was open all along
  const hrefs = await page.locator("a:visible").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  const href = ["/bookings", "/me", "/messages", "/profile", "/matches", "/courts"].find((h) => hrefs.includes(h));
  if (href) await page.locator(`a[href="${href}"]:visible`).first().click();
  await page.waitForTimeout(3000);
  check(Boolean(href) && pathOf(page) === "/account-pending", "A3 a page that was already open: the next tap leads there too", `${href} -> ${page.url()}; links ${j(hrefs)}`);

  const calls = []; open.on("response", (r) => { if (/rest\/v1|account-pending/.test(r.url())) calls.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, "").slice(0, 90)}`); });
  let hops = 0; open.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === open.mainFrame()) hops++; });   // real page loads, not history.replaceState
  await open.goto(`${WEB}/account-pending`, settled); await open.waitForTimeout(4000);
  const text = await open.locator("main").innerText();
  const wide = await open.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(hops === 1 && !/couldn.t load|something went wrong/i.test(text) && wide <= 0, "A4 the page stays put, shows no error, no sideways scrolling", `loads ${hops}, wide ${wide}: ${text.slice(0, 200)}; ${j(calls)}`);
  if (process.env.SHOT) await open.screenshot({ path: process.env.SHOT, fullPage: true });
  await open.getByRole("button", { name: "Keep my account", exact: true }).click();
  await open.waitForURL("**/profile").catch(() => {});
  await open.waitForTimeout(1000);
  const kept = await visit(open);
  check(q(`select count(*) from account_deletions where subject_id = '${X}' and status <> 'cancelled'`) === "0" && j(kept) === j(before), "A5 'Keep my account' brings every page back", j(kept));

  q(`select set_config('request.jwt.claim.sub', '${X}', false), request_account_deletion('web')`);
  q(`update account_deletions set status = 'closing' where subject_id = '${X}' and status = 'requested'`);
  await open.goto(`${WEB}/bookings`, settled); await open.waitForURL("**/account-closed**").catch(() => {});
  const cookies = (await ctx.cookies()).filter((c) => /auth-token/.test(c.name) && c.value).length;
  check(pathOf(open) === "/account-closed" && cookies === 0, "A6 a closed account is signed out and told so", `${open.url()}, session cookies ${cookies}`);

  const otherAfter = await visit(other);
  check(j(otherAfter) === j(otherBefore) && !Object.values(otherAfter).includes("/account-pending"), "A7 another player notices nothing", j(otherAfter));
} catch (e) { bad("journey stopped", `${String(e.message ?? e).slice(0, 400)}; url ${page?.url?.()}`); }
finally { await browser.close(); }
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);

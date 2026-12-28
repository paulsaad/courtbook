// Account deletion on the real website in Chrome, before and after stage s18 (0175: closed accounts read nothing).
// The gate is live when the local API's database has it registered (start.sh, 0175 and later); otherwise the same
// website runs on 0174, where a requested account's pages still open. Both must work: the website goes first.
//   A1 an active account: every page opens               A7 a page already open follows at its next tap      [gate]
//   A2 requested: every page, direct links included,      A8 "Keep my account" brings every page back
//      leads to /account-pending [gate] / opens [0174]    A9 "Delete my account now…": asks, closes, signs out
//   A3 the page stays put, no error, no sideways scroll   A10 Sign out there, and signing in again leads back [gate]
//   A4 the same page in Arabic                            A11 a late refusal of one account does not move another
//   A5 a failed status read is said; Try again works           signed in since; with no switch it does          [gate]
//   A6 a slow status read says "Checking"                 A12 pressing Keep or Sign out after a switch changes nothing
//                                                         A13 a closed account is signed out and told so
//                                                         A14 another player notices nothing throughout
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
const P = "e2e00000-0000-4000-8000-000000000002";
const GATE = q("select count(*) from pg_db_role_setting s, unnest(s.setconfig) c where s.setdatabase = (select oid from pg_database where datname = current_database()) and c = 'pgrst.db_pre_request=private.request_gate'") === "1";
console.log(`     gate ${GATE ? "live (0175)" : "not there (0174)"}`);
q("insert into deletion_worker (last_run_at) select now() where not exists (select 1 from deletion_worker)"); q("update deletion_worker set last_run_at = now()");
let n = 0;
function person() {   // a new account per scenario
  const id = `e2e00000-0000-4000-8000-0000000175${String(++n).padStart(2, "0")}`;
  q(`insert into auth.users (id, email) values ('${id}', 'pending${n}@e2e.test') on conflict do nothing`);
  q(`update profiles set name = 'Pending Tester', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${id}'`);
  return id;
}
const request = (id) => q(`select set_config('request.jwt.claim.sub', '${id}', false), request_account_deletion('web')`);
const statusOf = (id) => q(`select coalesce((select status from account_deletions where subject_id = '${id}' order by requested_at desc limit 1), 'none')`);
const PAGES = ["/", "/courts", "/bookings", "/matches", "/messages", "/profile", "/notifications", "/club/batroun", "/lessons"];
const settled = { waitUntil: "networkidle" }, j = JSON.stringify;
const pathOf = (pg) => new URL(pg.url()).pathname;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
let page;
async function as(id) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
  if (id) await ctx.addCookies(await sessionCookies(id));
  const pg = await ctx.newPage(); pg.setDefaultTimeout(15000); page = pg;
  return { ctx, pg };
}
async function become(ctx, id) { await ctx.clearCookies({ name: /auth-token/ }); await ctx.addCookies(await sessionCookies(id)); }
async function visit(pg) { const out = {}; for (const p of PAGES) { await pg.goto(WEB + p, settled); await pg.waitForTimeout(250); out[p] = pathOf(pg); } return out; }
const button = (pg, name) => pg.getByRole("button", { name, exact: true });
const STATUS = "**/rest/v1/rpc/my_account_deletion";
const sessionLeft = async (ctx) => (await ctx.cookies()).filter((c) => /auth-token/.test(c.name) && c.value).length;
try {
  const a = person(), { ctx, pg } = await as(a), other = await as(P);
  const before = await visit(pg), otherBefore = await visit(other.pg);
  check(!Object.values(before).some((u) => u.startsWith("/account-") || u === "/login"), "A1 an active account: every page opens", j(before));

  await pg.goto(`${WEB}/`, settled);
  request(a);
  const open = await ctx.newPage(); open.setDefaultTimeout(15000); page = open;
  const during = await visit(open);
  check(GATE ? PAGES.every((p) => during[p] === "/account-pending") : j(during) === j(before), `A2 requested: every page ${GATE ? "leads to /account-pending" : "still opens"}`, j(during));
  const hrefs = await pg.locator("a:visible").evaluateAll((as) => as.map((x) => x.getAttribute("href")));
  const href = ["/bookings", "/me", "/messages", "/profile", "/matches", "/courts"].find((h) => hrefs.includes(h));
  if (GATE) {
    if (href) await pg.locator(`a[href="${href}"]:visible`).first().click();
    await pg.waitForURL("**/account-pending").catch(() => {});
    check(Boolean(href) && pathOf(pg) === "/account-pending", "A7 a page that was already open follows at its next tap", `${href} -> ${pg.url()}`);
  }

  let loads = 0; open.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === open.mainFrame()) loads++; });   // real page loads, not history.replaceState
  await open.goto(`${WEB}/account-pending`, settled); await open.waitForTimeout(3000);
  const text = await open.locator("main").innerText();
  const wide = () => open.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(loads === 1 && !/couldn.t|something went wrong/i.test(text) && (await button(open, "Keep my account").count()) === 1 && (await wide()) <= 0, "A3 the page stays put, with Keep, no error, no sideways scrolling", `loads ${loads}: ${text.slice(0, 200)}`);
  if (process.env.SHOT) await open.screenshot({ path: process.env.SHOT, fullPage: true });

  await ctx.addCookies([{ name: "ms_lang", value: "ar", url: WEB }]);
  await open.goto(`${WEB}/account-pending`, settled); await open.waitForTimeout(500);
  const ar = await open.locator("main").innerText();
  check((await open.evaluate(() => document.documentElement.dir)) === "rtl" && !/[A-Za-z]{3,}/.test(ar.replace(/MatchSlot/g, "")) && /أبقِ حسابي/.test(ar) && (await wide()) <= 0, "A4 in Arabic: nothing left in English, right to left", ar.slice(0, 400));
  if (process.env.SHOT) await open.screenshot({ path: process.env.SHOT.replace(".png", "-ar.png"), fullPage: true });
  await ctx.clearCookies({ name: "ms_lang" });

  await open.route(STATUS, (r) => r.abort());
  await open.goto(`${WEB}/account-pending`, settled);
  const said = await open.getByText("We couldn't check your account.", { exact: false }).waitFor().then(() => true, () => false);
  await open.unroute(STATUS);
  await button(open, "Try again").click().catch(() => {});
  check(said && await button(open, "Keep my account").waitFor().then(() => true, () => false), "A5 a failed status read is said; Try again then shows the request");
  await open.route(STATUS, async (r) => { await new Promise((ok) => setTimeout(ok, 4000)); await r.continue(); });
  await open.goto(`${WEB}/account-pending`, { waitUntil: "domcontentloaded" });
  const checking = await open.getByText("Checking your account…").waitFor({ timeout: 3500 }).then(() => true, () => false);
  check(checking && await button(open, "Keep my account").waitFor().then(() => true, () => false), "A6 a slow status read says it is checking, then shows the request");
  await open.unroute(STATUS);

  await button(open, "Keep my account").click();
  await open.waitForURL("**/profile").catch(() => {});
  const kept = await visit(open);
  check(statusOf(a) === "cancelled" && j(kept) === j(before), "A8 'Keep my account' brings every page back", `${statusOf(a)} ${j(kept)}`);

  {
    const id = person(); request(id);
    const { ctx, pg } = await as(id);
    // the close route takes requests of its own origin only, and `next start` calls itself "localhost": this one there
    const LOCAL = WEB.replace("127.0.0.1", "localhost");
    await ctx.addCookies((await sessionCookies(id)).map((c) => ({ ...c, url: LOCAL })));
    await pg.goto(`${LOCAL}/account-pending`, settled);
    await pg.getByRole("button", { name: "Delete my account now…" }).click();
    const asked = await button(pg, "Delete my account").waitFor().then(() => true, () => false), still = statusOf(id);
    await button(pg, "Delete my account").click();
    await pg.waitForURL("**/account-closed**").catch(() => {});
    check(asked && still === "requested" && pathOf(pg) === "/account-closed" && !["requested", "cancelled", "none"].includes(statusOf(id)) && (await ctx.cookies(LOCAL)).filter((c) => /auth-token/.test(c.name) && c.value).length === 0,
      "A9 'Delete my account now…' asks first, then closes the account and signs this browser out", `${still} -> ${statusOf(id)} ${pg.url()}: ${(await pg.locator("main").innerText().catch(() => "")).slice(-420)}`);
    await ctx.close();
  }
  {
    const id = person(); request(id);
    const { ctx, pg } = await as(id);
    await pg.goto(`${WEB}/account-pending`, settled);
    await button(pg, "Sign out").click(); await pg.waitForURL(`${WEB}/`).catch(() => {}); await pg.waitForLoadState("networkidle").catch(() => {});
    const out = (await sessionLeft(ctx)) === 0 && pathOf(pg) === "/";
    await become(ctx, id); await pg.goto(`${WEB}/profile`, settled); await pg.waitForTimeout(300);
    check(out && statusOf(id) === "requested" && pathOf(pg) === (GATE ? "/account-pending" : "/profile"), "A10 Sign out works there; the request stays, and signing in again finds it", `${out} ${pg.url()}`);
    await ctx.close();
  }
  if (GATE) for (const swap of [false, true]) {
    const id = person(), { ctx, pg } = await as(id);
    let letGo; const held = new Promise((ok) => { letGo = ok; }); let caught = 0;
    // the page's own notice count, sent as this account, reaches the server only after the request (and the switch)
    await pg.route("**/rest/v1/rpc/unread_notice_counts", async (r) => { caught++; await held; await r.continue().catch(() => {}); });
    await pg.goto(`${WEB}/courts`, { waitUntil: "load" });
    for (let i = 0; i < 40 && !caught; i++) await pg.waitForTimeout(100);
    request(id);
    if (swap) await become(ctx, P);
    letGo(); await pg.waitForTimeout(3000);
    check(caught > 0 && pathOf(pg) === (swap ? "/courts" : "/account-pending"), swap ? "A11 the late refusal of one account does not move another signed in since" : "A11 (control) with no switch the same refusal leads to /account-pending", `held ${caught}, ${pg.url()}`);
    if (swap) check((await sessionLeft(ctx)) > 0, "A11 and the other account stays signed in");
    await ctx.close();
  }
  for (const what of ["Keep my account", "Sign out"]) {
    const id = person(); request(id);
    const { ctx, pg } = await as(id);
    await pg.goto(`${WEB}/account-pending`, settled); await button(pg, "Keep my account").waitFor();
    await become(ctx, P);
    await button(pg, what).click();
    const told = await pg.getByText("You're now signed in to a different account in this browser", { exact: false }).waitFor({ timeout: 6000 }).then(() => true, () => false);
    check(told && statusOf(id) === "requested" && statusOf(P) === "none" && (await sessionLeft(ctx)) > 0, `A12 after a switch, '${what}' changes neither account and says so`, `${told} ${statusOf(id)} ${pg.url()}`);
    await ctx.close();
  }
  {
    const id = person(); request(id); q(`update account_deletions set status = 'closing' where subject_id = '${id}'`);
    const { ctx, pg } = await as(id);
    await pg.goto(`${WEB}${GATE ? "/bookings" : "/profile"}`, settled); await pg.waitForURL("**/account-closed**").catch(() => {});
    check(pathOf(pg) === "/account-closed" && (await sessionLeft(ctx)) === 0, "A13 a closed account is signed out and told so", pg.url());
    await ctx.close();
  }
  const otherAfter = await visit(other.pg);
  check(j(otherAfter) === j(otherBefore) && !Object.values(otherAfter).includes("/account-pending"), "A14 another player notices nothing", j(otherAfter));
} catch (e) { bad("journey stopped", `${String(e.message ?? e).slice(0, 400)}; url ${page?.url?.()}`); }
finally { await browser.close(); }
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);

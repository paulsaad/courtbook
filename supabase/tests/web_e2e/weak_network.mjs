// WS9 (overnight 14 Dec): weak and interrupted connections on the real website + database. For each case the PAGE must
// never claim an operation that did not happen, and the DATABASE must hold exactly what happened:
//   W1 offline at Reserve: the panel says so and stays; no booking. Back online, Reserve books it once
//   W2 lost answer (the request reaches the database, the answer is dropped): the page shows no confirmation; Reserve
//      again (same selection) answers with THAT booking; exactly one booking exists
//   W3 double tap on Reserve on a slow (3G-like) connection: one booking
//   W4 lost answer on Cancel: the page does not say "cancelled"; after a reload it shows the truth (cancelled); one
//      cancellation, the slot free again
//   W5 two tabs, stale availability: tab B tries the time tab A just booked: refused with a clear message; no booking
//   W6 session expired (cookies gone): Reserve does not book; the page asks to sign in
// Days +10 to +13 only: run.sh's other journeys and controls book on days +4, +6, +8 and +9.
//   W7 every page in this journey settles (no endless spinner) within 45 s on the slow profile
// LOCAL ONLY (run.sh). Player: the fixtures' Rana Player (age, name and phone already set).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";
const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, psql = (process.env.PSQL ?? "psql").split(" ");
const q = (sql) => { const r = spawnSync(psql[0], [...psql.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", sql], { encoding: "utf8" }); if (r.status !== 0) throw new Error(`psql: ${r.stderr}`); return r.stdout.trim(); };
let oks = 0, fails = 0; const check = (c, m, d) => { if (c) { oks++; console.log(`ok   ${m}`); } else { fails++; console.log(`FAIL ${m}${d ? `\n     ${d}` : ""}`); } };
const P = "e2e00000-0000-4000-8000-000000000002";
async function cookiesFor(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = []; const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  await sb.auth.setSession({ access_token: token, refresh_token: "e2e-no-refresh" }); return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
q(`update clubs set max_upcoming_bookings = 20 where slug = 'batroun'`);
const TZ = q("select timezone from clubs where slug = 'batroun'");
const dayAt = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + n * 86400e3));
const mine = (extra = "") => Number(q(`select count(*) from bookings where player_id = '${P}' and status = 'confirmed' ${extra}`));
const SLOW = { offline: false, latency: 400, downloadThroughput: 50e3, uploadThroughput: 50e3 };
async function chooseFree(p, nth = 0) {
  const labels = await p.getByRole("button", { name: /, free$/ }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  const label = labels[nth]; const cell = p.getByRole("button", { name: label, exact: true });
  for (let i = 0; i < 6; i++) { await cell.click().catch(() => {}); if (await p.getByRole("dialog", { name: "Book this time" }).waitFor({ timeout: 4000 }).then(() => true, () => false)) return { sheet: p.getByRole("dialog", { name: "Book this time" }), label }; }
  throw new Error(`the booking sheet for ${label} did not open`);
}
const reserveBtn = (sheet) => sheet.getByRole("button", { name: /^Reserve/ });
let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await ctx.addCookies(await cookiesFor(P));
  // W1 offline at Reserve
  { const page = await ctx.newPage(); current = page; await page.goto(`${WEB}/club/batroun?date=${dayAt(10)}`, { waitUntil: "networkidle" });
    const before = mine(); const { sheet } = await chooseFree(page, 0); await sheet.getByText(/\$\d/).first().waitFor({ timeout: 15000 });
    await ctx.setOffline(true); await reserveBtn(sheet).click(); await page.waitForTimeout(1500);
    const text = await sheet.innerText().catch(() => "");
    check(/offline|connection|internet/i.test(text) && new URL(page.url()).pathname.startsWith("/club/"), "W1 offline at Reserve: the panel says the connection is missing and stays open", text.slice(0, 160));
    check(mine() === before, "W1 ...and nothing was booked");
    await ctx.setOffline(false); await page.waitForTimeout(500); await reserveBtn(sheet).click();
    await page.waitForURL((u) => u.pathname.startsWith("/bookings/"), { timeout: 20000 }).catch(() => {});
    check(new URL(page.url()).pathname.startsWith("/bookings/") && mine() === before + 1, "W1 back online, the same Reserve books it once", `${page.url()} ${mine()} vs ${before + 1}`);
    await page.close(); }
  // W2 lost answer
  { const page = await ctx.newPage(); current = page; await page.goto(`${WEB}/club/batroun?date=${dayAt(11)}`, { waitUntil: "networkidle" });
    const before = mine(); const { sheet } = await chooseFree(page, 1); await sheet.getByText(/\$\d/).first().waitFor({ timeout: 15000 });
    let dropped = 0; await page.route("**/rest/v1/rpc/reserve_quoted", async (r) => { if (dropped === 0) { dropped++; await r.fetch().catch(() => {}); return r.abort("connectionreset"); } return r.continue(); });
    await reserveBtn(sheet).click(); await page.waitForTimeout(2000);
    const after1 = mine(); const text = await sheet.innerText().catch(() => "");
    check(after1 === before + 1, "W2 the dropped request did reach the database (one booking made)", `${after1} vs ${before + 1}`);
    check(!new URL(page.url()).pathname.startsWith("/bookings/") && !/confirmed/i.test(text.split("\n").slice(0, 3).join(" ")), "W2 ...but the page claims nothing: no booking page, no confirmation", page.url());
    await reserveBtn(sheet).click().catch(() => {}); await page.waitForURL((u) => u.pathname.startsWith("/bookings/"), { timeout: 20000 }).catch(() => {});
    check(new URL(page.url()).pathname.startsWith("/bookings/") && mine() === before + 1, "W2 Reserve again answers with THAT booking: still exactly one", `${page.url()} ${mine()}`);
    await page.close(); }
  // W3 double tap on a slow connection
  { const page = await ctx.newPage(); current = page; await page.goto(`${WEB}/club/batroun?date=${dayAt(12)}`, { waitUntil: "networkidle" });
    const before = mine(); const { sheet } = await chooseFree(page, 2); await sheet.getByText(/\$\d/).first().waitFor({ timeout: 15000 });
    const cdp = await ctx.newCDPSession(page); await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", SLOW);
    const b = reserveBtn(sheet); await b.click(); await b.click({ timeout: 1500 }).catch(() => {}); await b.click({ timeout: 1500 }).catch(() => {});
    await page.waitForURL((u) => u.pathname.startsWith("/bookings/"), { timeout: 45000 }).catch(() => {});
    check(mine() === before + 1, "W3 three taps on Reserve over a slow connection: exactly one booking", `${mine()} vs ${before + 1}`);
    check(new URL(page.url()).pathname.startsWith("/bookings/"), "W7 the slow booking flow settles on the booking page (no endless spinner, under 45 s)", page.url());
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await page.close(); }
  // W4 lost answer on Cancel
  { const id = q(`select id from bookings where player_id = '${P}' and status = 'confirmed' and (start_at at time zone '${TZ}')::date = '${dayAt(10)}' order by created_at desc limit 1`);   // W1's own booking
    const page = await ctx.newPage(); current = page; await page.goto(`${WEB}/bookings/${id}`, { waitUntil: "networkidle" });
    let dropped = 0; await page.route("**/rest/v1/rpc/cancel_booking", async (r) => { if (dropped === 0) { dropped++; await r.fetch().catch(() => {}); return r.abort("connectionreset"); } return r.continue(); });
    await page.getByRole("button", { name: /^Cancel/ }).first().click(); await page.waitForTimeout(500);
    const confirm = page.getByRole("button", { name: /Yes, cancel|Cancel booking|Confirm/ }).last(); if (await confirm.count()) await confirm.click().catch(() => {});
    await page.waitForTimeout(2000);
    const status = q(`select status from bookings where id = '${id}'`); const shown = await page.locator("main").innerText();
    check(status === "cancelled", "W4 the dropped cancel reached the database (cancelled)", status);
    check(!/booking (was )?cancelled|you cancelled/i.test(shown) || /couldn|connection|try again/i.test(shown), "W4 ...the page did not claim success on the lost answer", shown.slice(0, 200));
    await page.reload({ waitUntil: "networkidle" }); const after = await page.locator("main").innerText();
    check(/cancel/i.test(after) && !(await page.getByRole("button", { name: /^Cancel booking/ }).count()), "W4 after a reload the page shows the truth: cancelled, nothing left to cancel", after.slice(0, 160));
    check(q(`select count(*) from bookings where id = '${id}' and status = 'cancelled'`) === "1", "W4 one cancellation, recorded once");
    await page.close(); }
  // W5 two tabs, stale availability
  { const A = await ctx.newPage(), B = await ctx.newPage(); current = B; const url = `${WEB}/club/batroun?date=${dayAt(13)}`;
    await A.goto(url, { waitUntil: "networkidle" }); await B.goto(url, { waitUntil: "networkidle" });
    const { sheet: sa, label } = await chooseFree(A, 3); const sbB = await (async () => { const cell = B.getByRole("button", { name: label, exact: true }); for (let i = 0; i < 6; i++) { await cell.click().catch(() => {}); if (await B.getByRole("dialog", { name: "Book this time" }).waitFor({ timeout: 4000 }).then(() => true, () => false)) return B.getByRole("dialog", { name: "Book this time" }); } return null; })();
    await sa.getByText(/\$\d/).first().waitFor({ timeout: 15000 }); await sbB?.getByText(/\$\d/).first().waitFor({ timeout: 15000 });
    const before = mine(); await reserveBtn(sa).click(); await A.waitForURL((u) => u.pathname.startsWith("/bookings/"), { timeout: 20000 }).catch(() => {});
    await reserveBtn(sbB).click(); await B.waitForTimeout(2500);
    const text = await B.locator("body").innerText();
    check(mine() === before + 1, "W5 tab B, showing stale availability, did not book the time tab A took", `${mine()} vs ${before + 1}`);
    check(/taken|no longer|not free|just been booked|someone/i.test(text) && !new URL(B.url()).pathname.startsWith("/bookings/"), "W5 ...and says clearly that the time was taken", text.slice(0, 200));
    await A.close(); await B.close(); }
  // W6 session expired
  { const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }); await c2.addCookies(await cookiesFor(P));
    const page = await c2.newPage(); current = page; await page.goto(`${WEB}/club/batroun?date=${dayAt(13)}`, { waitUntil: "networkidle" });
    const before = mine(); const { sheet } = await chooseFree(page, 4); await sheet.getByText(/\$\d/).first().waitFor({ timeout: 15000 });
    await c2.clearCookies(); await reserveBtn(sheet).click(); await page.waitForTimeout(3000);
    const t = await page.locator("body").innerText();
    check(mine() === before, "W6 with the session gone, Reserve books nothing", `${mine()} vs ${before}`);
    const st = await page.getByRole("dialog", { name: "Book this time" }).innerText().catch(() => t);
    check(new URL(page.url()).pathname === "/login" || /sign in/i.test(st), "W6 ...and asks to sign in", `${page.url()} | ${st.replace(/\s+/g, " ").slice(-220)}`);
    await c2.close(); }
  await ctx.close();
} catch (e) { fails++; console.log(`FAIL journey stopped: ${String(e?.message ?? e).split("\n")[0]}`); try { await current?.screenshot({ path: "/tmp/weak_network_failure.png" }); } catch { /* gone */ } }
finally { await browser.close(); }
console.log(`summary: ${oks} ok, ${fails} FAIL`); process.exit(fails ? 1 : 0);

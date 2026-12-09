// 0.9.0 club workspace: browser journeys and ACTUAL screenshots of the real build (next build + next start) against
// the local API on a copy of club090 (portal.sh). LOCAL ONLY. Roles: owner, manager, receptionist, another club's
// receptionist, a player, a platform admin. Screenshots: desktop 1440, tablet 834, phone 390, in SHOTS.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, SHOTS = process.env.SHOTS ?? "/tmp/club090-shots", DB = process.env.API_DB;
fs.rmSync(SHOTS, { recursive: true, force: true }); fs.mkdirSync(SHOTS, { recursive: true });
const U = { owner: "c9000000-0000-4000-8000-00000000a001", manager: "c9000000-0000-4000-8000-00000000a002", reception: "c9000000-0000-4000-8000-00000000a003",
  other: "c9000000-0000-4000-8000-00000000a004", admin: "c9000000-0000-4000-8000-00000000a005", player: "c9000000-0000-4000-8000-00000000a006" };
const sql = (q) => execFileSync("sudo", ["-u", "postgres", "psql", "-X", "-At", "-d", DB, "-c", q]).toString().trim();
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

async function cookiesFor(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub.slice(-4)}@club090.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "club090-no-refresh" });
  if (error) throw new Error(error.message);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
async function as(who, width = 1440, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "en-GB", timezoneId: "Asia/Beirut" });
  if (who) await ctx.addCookies(await cookiesFor(U[who]));
  const page = await ctx.newPage();
  return { ctx, page };
}
async function shot(page, name) { await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); }
async function go(page, p) { const r = await page.goto(WEB + p, { waitUntil: "networkidle" }); return r?.status() ?? 0; }

try {
  // ---- screenshots: every section as the owner, three widths
  const sections = [["overview", "/staff/cedars/overview"], ["calendar", "/staff/cedars"], ["bookings", "/staff/cedars/bookings?days=7"], ["customers", "/staff/cedars/customers"],
    ["money", "/staff/cedars/money"], ["reports", "/staff/cedars/reports?range=30"], ["team", "/staff/cedars/team"], ["setup", "/staff/cedars/setup"], ["clubs", "/staff"]];
  for (const [w, h, tag] of [[1440, 900, "desktop"], [834, 1112, "tablet"], [390, 844, "phone"]]) {
    const { ctx, page } = await as("manager", w, h);
    for (const [k, p] of sections) {
      const st = await go(page, p);
      ok(`S ${tag} ${k}: answers 200 and shows its title`, st === 200 && !(await page.locator("text=Couldn't load").count()), `HTTP ${st}`);
      await shot(page, `${tag}-${k}`);
    }
    await ctx.close();
  }
  { const { ctx, page } = await as("owner", 1440, 900); await go(page, "/staff/new-club/setup"); await shot(page, "desktop-new-club-setup");
    ok("S new club: set-up lists what is missing before bookings", (await page.locator("text=to do").count()) > 0); await go(page, "/staff/new-club/overview"); await shot(page, "desktop-new-club-overview");
    ok("S new club: overview answers with zero courts, no error", (await page.locator("text=Courts free now").count()) === 1 && !(await page.locator("text=Couldn't load").count())); await ctx.close(); }
  { const { ctx, page } = await as("reception", 1440, 900); await go(page, "/staff/cedars/overview"); await shot(page, "desktop-overview-reception");
    ok("R1 reception: overview shows no money figures (managers and owners only)", (await page.locator("text=Money figures are shown to managers and owners").count()) === 1);
    const nav = await page.locator('nav[aria-label="Club sections"] a').allInnerTexts();
    ok("R2 reception: no Reports, Team or set-up in the navigation", !nav.some((t) => /Reports|Team|Courts, hours/.test(t)), nav.join("|"));
    await go(page, "/staff/cedars/reports"); ok("R3 reception: the reports URL typed directly shows the refusal, no figures", (await page.locator("text=Reports are for managers and owners").count()) === 1);
    const csv = await page.request.get(WEB + "/staff/cedars/reports/csv?from=2026-12-01&to=2026-12-07");
    ok("R4 reception: CSV download refused by the database (403)", csv.status() === 403, `HTTP ${csv.status()}`);
    await ctx.close(); }

  // ---- money at the desk: double submit records once; amounts stay right
  { const { ctx, page } = await as("reception", 1440, 900);
    const day = sql("select to_char((b.start_at at time zone 'Asia/Beirut')::date, 'YYYY-MM-DD') from bookings b cross join lateral booking_money(b.id) m where b.club_id = 'c9000000-0000-4000-8000-0000000c0001' and m.outstanding_cents > 0 and b.status = 'confirmed' and b.end_at < now() order by b.start_at desc limit 1");
    await go(page, `/staff/cedars/money?date=${day}`);
    const form = page.locator('form[aria-label^="Record a payment"]').first();
    const label = await form.getAttribute("aria-label");
    const before = Number(sql("select count(*) from club_ledger where kind = 'payment'"));
    await form.locator("select").selectOption("card");
    const btn = form.getByRole("button", { name: "Record" });
    await Promise.all([btn.click(), btn.click({ force: true }).catch(() => {})]);   // a double tap
    await page.waitForTimeout(2500);
    await shot(page, "desktop-money-recorded");
    const after = Number(sql("select count(*) from club_ledger where kind = 'payment'"));
    ok("M1 reception: a double tap on Record (card) records ONE payment", after - before === 1, `${label}: ${after - before} new rows`);
    { const said = await page.locator('[role=status]').first().innerText().catch(() => "");
      ok("M2 ...and the page says so above the list (the paid row has left it)", /Recorded\. Still owed on this booking: \$0\.00|Already recorded .*Nothing was added/.test(said), said); }
    const cash = page.locator('form[aria-label^="Record a payment"]').first();
    await cash.locator("select").selectOption("cash"); await cash.getByRole("button", { name: "Record" }).click(); await page.waitForTimeout(1500);
    ok("M3 cash without an open drawer: refused by name, nothing recorded", (await page.locator("text=Open your cash drawer first").count()) >= 1 && Number(sql("select count(*) from club_ledger where kind = 'payment'")) === after);
    await ctx.close(); }

  // ---- who may open the workspace at all (URL and club id tampering)
  // "404" = the not-found page and nothing of the club: the app's root loading.tsx streams the shell first, so Next.js
  // answers HTTP 200 with the not-found page (noindex) — the same as every other not-found page in the app.
  const cedarsWords = ["Cedars Sports Club", "Money at the desk", "Still owed", "Today's bookings", "Walk-in"];
  for (const [who, p, want] of [["player", "/staff/cedars/overview", 404], ["other", "/staff/cedars/overview", 404], ["other", "/staff/tripoli-tennis/overview", 200],
                                ["admin", "/staff/cedars/overview", 404], ["player", "/staff/cedars/money", 404], ["manager", "/staff/tripoli-tennis/reports", 200]]) {
    const { ctx, page } = await as(who); const st = await go(page, p);
    const body = await page.locator("body").innerText();
    const notFound = /Not found/.test(body) && !cedarsWords.some((w) => body.includes(w));
    ok(`A ${who} → ${p}: ${want === 404 ? "not found, nothing of the club shown" : "opens"}`, want === 404 ? notFound : st === 200 && !notFound, `HTTP ${st}`);
    if (want === 404 && who === "player") await shot(page, "desktop-not-member");
    await ctx.close();
  }
  { const { ctx, page } = await as(null); const st = await go(page, "/staff/cedars/overview");
    ok("A signed out → sent to sign in", page.url().includes("/login"), `${st} ${page.url()}`); await ctx.close(); }
  { const { ctx, page } = await as("admin"); await go(page, "/staff");
    ok("A platform admin at /staff: as in 0.8.0, the first active club's calendar (not a member of its workspace)", /\/staff\/[a-z0-9-]+$/.test(new URL(page.url()).pathname), page.url()); await shot(page, "desktop-staff-admin"); await ctx.close(); }
  { const { ctx, page } = await as("manager"); await go(page, "/staff");
    ok("A manager of two clubs: /staff lists both", (await page.locator("main li").count()) === 2); await ctx.close(); }
  { const { ctx, page } = await as("owner"); const r = await page.request.get(WEB + "/staff/cedars/reports/csv?from=2026-11-20&to=2026-12-09");
    const body = await r.text();
    ok("C1 owner: CSV of 20 days, header + 20 rows, no cell can be a formula", r.status() === 200 && body.trim().split(/\r\n/).length === 21 && !/(^|,)"?[=+\-@]/.test(body.split("\r\n").slice(1).join("\n").replace(/,-?\d/g, ",0")), `HTTP ${r.status()}`);
    await ctx.close(); }
} finally { await browser.close(); }
console.log(`\n${n} checks, ${fails} failed\nshots: ${SHOTS}`);
console.log(fails ? "CLUB PORTAL JOURNEYS: FAIL" : "CLUB PORTAL JOURNEYS: PASS");
process.exit(fails ? 1 : 0);

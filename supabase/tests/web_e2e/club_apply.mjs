// 0150 (16 Dec; Paul's brief WS2–WS6, WS14): the club-first journey in Chrome against the real website build and the
// local API (LOCAL ONLY, like every journey here). Screenshots to SHOTS (default /tmp/club-apply-shots).
//   K1 the home page serves two audiences: "Player" (current) and "Club Owner" (/for-clubs); desktop bar "For clubs"
//   K2 /for-clubs signed out: "Register your club" asks to sign in first (one account system)
//   K3 an applicant fills the three steps, reviews, sends once; the status page says "Under review"; nothing granted
//   K4 a player cannot open MatchSlot's queue; another person cannot open the applicant's application
//   K5 MatchSlot's dashboard counts it; the queue lists it; the admin approves with a verification (one tap) and an optional note
//   K6 the approval notice opens this application by its id; the applicant sees "Approved" and "Set up your club";
//      set-up shows Publish, disabled until every step is done
//   K7 the approved club is not public (a signed-out visitor does not find it on /courts)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const SHOTS = process.env.SHOTS ?? "/tmp/club-apply-shots"; mkdirSync(SHOTS, { recursive: true });
const psql = (process.env.PSQL ?? "psql").split(" ");
function q(sql) {
  const r = spawnSync(psql[0], [...psql.slice(1), "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout.trim();
}
let fails = 0, oks = 0;
const check = (cond, m, d) => { if (cond) { oks++; console.log(`ok   ${m}`); } else { fails++; console.log(`FAIL ${m}${d ? `\n     ${d}` : ""}`); } };
async function cookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "e2e-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const ID = (n) => `e2e00000-0000-4000-8000-0000000000${n}`;
const U = { applicant: ID("d1"), admin: ID("d2"), player: ID("d3") };
q(`insert into auth.users (id, email) values ${Object.entries(U).map(([k, id]) => `('${id}', 'apply-${k}@e2e.test')`).join(", ")} on conflict do nothing`);
q(`update auth.users set email_confirmed_at = now() where id in (${Object.values(U).map((id) => `'${id}'`).join(", ")})`);   // R4: a confirmed e-mail, as real users have
for (const [k, id] of Object.entries(U)) q(`update profiles set name = 'Apply ${k}', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${id}'`);
q(`update profiles set roles = '{player,admin}' where id = '${U.admin}'`);
// a clean start for this journey: its own earlier applications and clubs are removed (scratch database only)
q(`set session_replication_role = replica; delete from admin_notifications where application_id in (select id from club_applications where applicant = '${U.applicant}');
   delete from club_application_events where application_id in (select id from club_applications where applicant = '${U.applicant}');
   delete from club_staff where club_id in (select club_id from club_applications where applicant = '${U.applicant}' and club_id is not null);
   delete from club_access_log where club_id in (select club_id from club_applications where applicant = '${U.applicant}' and club_id is not null);
   delete from clubs where id in (select club_id from club_applications where applicant = '${U.applicant}' and club_id is not null);
   delete from club_applications where applicant = '${U.applicant}'`);
const CLUB = `Harbour Padel ${Date.now() % 100000}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => {});
async function ctx(who, vp = { width: 1280, height: 900 }) {
  const c = await browser.newContext({ viewport: vp });
  if (who) await c.addCookies(await cookies(U[who]));
  const p = await c.newPage(); p.setDefaultTimeout(20000); return [c, p];
}
const go = async (p, path) => { await p.goto(`${WEB}${path}`, { waitUntil: "domcontentloaded" }); await p.waitForLoadState("networkidle").catch(() => {}); };
let appId = null, slug = null;
try {
  // K1: home, both widths
  for (const [name, vp] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
    const [c, p] = await ctx(null, vp);
    await go(p, "/");
    // 19 Dec (Paul, approved): Home shows three equal role cards (role-selector) instead of the Player | Club Owner pill
    const sw = p.getByTestId("role-selector");
    check(await sw.isVisible(), `K1 ${name}: the home page shows Player / Coach / Club Owner`);
    check((await p.getByTestId("role-player").getAttribute("aria-current")) === "page" && (await p.getByTestId("role-owner").getAttribute("href")) === "/for-clubs"
      && (await p.getByTestId("role-coach").getAttribute("href")) === "/for-coaches",
      `K1 ${name}: Player is the current side; Club Owner opens /for-clubs, Coach /for-coaches`);
    if (name === "desktop") check(await p.locator('header nav[aria-label="Main"] a[href="/for-clubs"]').isVisible(), "K1 desktop: For clubs in the top bar");
    await shot(p, `home-${name}`);
    await go(p, "/for-clubs"); await shot(p, `for-clubs-${name}`);
    check(await p.getByRole("heading", { name: "Run your club on MatchSlot" }).isVisible(), `K1 ${name}: /for-clubs opens with its heading`);
    await c.close();
  }
  // K2: registering needs an account
  { const [c, p] = await ctx(null); await go(p, "/for-clubs"); await p.getByTestId("register-club").click(); await p.waitForURL(/\/login/);
    check(new URL(p.url()).searchParams.get("next") === "/for-clubs/apply", "K2 signed out: Register your club asks to sign in, then returns to the form", p.url()); await c.close(); }
  // K3: the applicant applies (phone width: the form must work on a phone)
  { const [c, p] = await ctx("applicant", { width: 390, height: 844 });
    await go(p, "/for-clubs/apply"); await shot(p, "apply-step1-phone");
    await p.getByLabel("Club name").fill(CLUB); await p.getByText("Padel", { exact: true }).click();
    await p.getByRole("button", { name: "Continue" }).click(); await p.getByRole("heading", { name: "Location and contact" }).waitFor();
    await p.getByLabel(/Street address/).fill("Port road 1"); await p.getByLabel(/Club phone/).fill("+961 6 123 456");
    await p.getByPlaceholder(/Latitude/).fill("34.4367"); await p.getByPlaceholder(/Longitude/).fill("35.8302");
    await shot(p, "apply-step2-phone");
    await p.getByRole("button", { name: "Continue" }).click(); await p.getByRole("heading", { name: "Ownership" }).waitFor();
    await p.getByLabel("Your full name").fill("Nadim Harb"); await p.getByLabel("Your phone").fill("+961 3 555 111");
    await p.getByLabel("I own the club").check(); await p.getByLabel(/Code on the club's official page/).check();
    await p.getByLabel(/The page where you posted the code/).fill("instagram.com/harbourpadel");
    await p.getByRole("checkbox", { name: /authorised to act on behalf of this club/ }).check();   // Paul (16 Dec): mandatory
    await shot(p, "apply-step3-phone");
    await p.getByRole("button", { name: "Review" }).click(); await p.getByRole("heading", { name: "Review and send" }).waitFor();
    await shot(p, "apply-review-phone");
    await p.getByTestId("send-application").click(); await p.waitForURL(/\/for-clubs\/applications/);
    await p.waitForLoadState("networkidle").catch(() => {}); await shot(p, "applications-submitted-phone");
    appId = q(`select id from club_applications where applicant = '${U.applicant}' and club_name = '${CLUB}'`);
    const row = p.getByTestId("application-row").filter({ hasText: CLUB });
    check((await row.getAttribute("data-status")) === "submitted" && (await row.textContent()).includes("Under review"), "K3 sent: the status page shows the club Under review", await row.textContent().catch(() => ""));
    check(q(`select count(*) from admin_notifications where application_id = '${appId}'`) === "1", "K3 exactly one email to MatchSlot queued");
    check(q(`select count(*) from club_staff where profile_id = '${U.applicant}'`) === "0", "K3 applying granted nothing (no club membership)");
    await c.close(); }
  // K4: refusals
  { const [c, p] = await ctx("player"); await go(p, "/admin/applications");
    check((await p.locator("body").innerText()).includes("Admins only."), "K4 a player cannot open MatchSlot's queue");
    await go(p, `/for-clubs/apply?id=${appId}`);
    check((await p.locator("body").innerText()).includes("isn't available"), "K4 another person cannot open the applicant's application"); await c.close(); }
  // K5: MatchSlot decides
  { const [c, p] = await ctx("admin"); await go(p, "/admin");
    check(await p.getByRole("link", { name: /Club Applications, \d+ to review/ }).isVisible(), "K5 the admin dashboard counts applications to review");
    await go(p, "/admin/applications"); await shot(p, "admin-queue-desktop");
    await p.getByRole("link", { name: new RegExp(CLUB) }).click(); await p.getByRole("heading", { name: CLUB }).waitFor();
    await shot(p, "admin-application-desktop");
    check((await p.locator("body").innerText()).includes("instagram.com/harbourpadel"), "K5 the admin sees the verification details");
    check(/Declaration\s*Given/.test(await p.locator("body").innerText()), "K5 the admin sees the applicant's declaration (Paul, 16 Dec: mandatory)");
    // 0154 (Paul's acceptance, 17 Dec): one tap for how ownership was verified; a note is optional
    await p.getByRole("radio", { name: "Code seen on the club's official page" }).click();
    await p.getByLabel("Note (optional)").fill("Code seen on the club's Instagram bio");
    await p.getByTestId("approve").click();
    await p.getByText("Approved.", { exact: true }).waitFor({ timeout: 20000 }).catch(() => {});   // the check below reports a refusal as K5
    await shot(p, "admin-approved-desktop");
    slug = q(`select c.slug from clubs c join club_applications a on a.club_id = c.id where a.id = '${appId}'`);
    check(!!slug, "K5 approved: the club exists", slug); await c.close(); }
  // K6: the owner
  { const [c, p] = await ctx("applicant");
    appId = q(`select id from club_applications where applicant = '${U.applicant}' and club_name = '${CLUB}'`);
    // 0154 (Paul, 17 Dec): the decision notice opens this application by its id, never by time
    await go(p, "/notifications");
    const note = p.getByRole("link").filter({ hasText: `${CLUB} is approved` }).first();
    check((await note.getAttribute("href")) === `/for-clubs/applications#application-${appId}`, "K6 the approval notice links to this application by its id", await note.getAttribute("href"));
    await note.click(); await p.waitForURL(new RegExp(`/for-clubs/applications#application-${appId}$`));
    const row = p.getByTestId("application-row").filter({ hasText: CLUB });
    check((await row.getAttribute("data-status")) === "approved", "K6 the applicant sees Approved");
    await row.getByRole("link", { name: "Set up your club" }).click(); await p.waitForURL(new RegExp(`/staff/${slug}/setup`));
    const pub = p.getByTestId("publish-club");
    await pub.waitFor({ timeout: 30000 }).catch(() => {}); await shot(p, "owner-setup-desktop");   // the page streams in after its loading skeleton
    check(await pub.isVisible() && await pub.isDisabled(), "K6 set-up offers Publish to the owner, disabled until every step is done");
    await c.close(); }
  // K7: not public
  { const [c, p] = await ctx(null); await go(p, `/club/${slug}`);
    check(!(await p.locator("body").innerText()).includes(CLUB), "K7 a signed-out visitor cannot see the unpublished club"); await c.close(); }
} catch (e) {
  fails++; console.log(`FAIL journey stopped: ${String(e?.message ?? e).split("\n").slice(0, 3).join(" ")}`);
} finally { await browser.close(); }
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);

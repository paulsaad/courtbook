// WS7 (16 Dec night): "Report this club" (Paul's decision 6, 0152) end to end in Chrome, against the real website build
// and database API (see run.sh):
//   CR1 a signed-in player reports a published club from its page (reason, Send); one open club report, theirs
//   CR2 the admin's Reports page lists it as a Club report with "Open the club" linking to the club's admin page
//   CR3 the club is renamed (name and address): the same report still leads to it, by its id (admin_report_clubs)
//   CR4 the link opens the club's admin page
// The club's name and slug are restored at the end (other journeys use it).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const ADM = "e2e00000-0000-4000-8000-000000000030", PLAYER = "e2e00000-0000-4000-8000-000000000002";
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
const settled = { waitUntil: "networkidle" };
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const CLUB = q("select id || '|' || slug || '|' || name from clubs where active and not is_demo and fixture_retired_at is null order by created_at limit 1").split("|");
const [CID, SLUG, NAME] = CLUB;
let current = null;
try {
  if (!CID) throw new Error("no published club to report");
  q(`insert into auth.users (id, email) values ('${ADM}', 'admin@e2e.test') on conflict do nothing`);
  q(`update profiles set name = 'Ada Admin', roles = array_append(array_remove(roles, 'admin'), 'admin') where id = '${ADM}'`);
  q(`update profiles set rules_accepted_at = coalesce(rules_accepted_at, now()), age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'web') where id = '${PLAYER}'`);
  q(`delete from reports where target_kind = 'club' and target_key = '${CID}'`);
  // CR1: the player reports the club from its page, on a phone
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await pctx.addCookies(await sessionCookies(PLAYER));
  const p = await pctx.newPage(); p.setDefaultTimeout(15000); current = p;
  await p.goto(`${WEB}/club/${SLUG}`, settled);
  await p.getByTestId("report-club").click();
  await p.getByRole("radio", { name: "Spam" }).click();
  await p.getByRole("button", { name: "Send report" }).click();
  await p.getByRole("button", { name: "Done" }).waitFor();
  const row = q(`select count(*) || '|' || min(reporter_id::text) || '|' || min(status) from reports where target_kind = 'club' and target_key = '${CID}'`);
  check(row === `1|${PLAYER}|open`, `CR1 the player reports ${NAME} from its page: one open club report, theirs`, row);
  // CR2: the admin sees it, with a link to the club's admin page
  const actx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await actx.addCookies(await sessionCookies(ADM));
  const a = await actx.newPage(); a.setDefaultTimeout(15000); current = a;
  await a.goto(`${WEB}/admin/reports`, settled);
  const link = a.getByTestId("open-reported-club").first();
  const href = await link.getAttribute("href", { timeout: 8000 }).catch(() => null);
  check(href === `/admin/clubs/${SLUG}`, "CR2 the admin's Reports page lists the Club report with 'Open the club' to its admin page", href);
  // CR3: renamed club (name and address), same report
  q(`update clubs set name = '${NAME} Renamed', slug = '${SLUG}-renamed' where id = '${CID}'`);
  await a.goto(`${WEB}/admin/reports`, settled);
  const href2 = await a.getByTestId("open-reported-club").first().getAttribute("href", { timeout: 8000 }).catch(() => null);
  check(href2 === `/admin/clubs/${SLUG}-renamed`, "CR3 after the club is renamed, the report still leads to it (by its id, not the report's text)", href2);
  // CR4: the link opens the club's admin page
  await a.getByTestId("open-reported-club").first().click();
  await a.waitForURL(`**/admin/clubs/${SLUG}-renamed`);
  const shown = await a.getByText(`${NAME} Renamed`).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
  check(shown, "CR4 the link opens the club's admin page", `${a.url()}: ${(await a.locator("main").innerText().catch(() => "")).slice(0, 200)}`);
} catch (e) {
  bad("journey stopped", `${String(e.message ?? e).slice(0, 300)}; url ${current?.url?.()}`);
} finally {
  try { q(`update clubs set name = '${NAME.replace(/'/g, "''")}', slug = '${SLUG}' where id = '${CID}'`); } catch {}
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);

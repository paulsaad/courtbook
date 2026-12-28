// 0159 (18 Dec; Paul's overnight brief WS6-WS11): the coaching journey in Chrome against the real website build and the
// local API (LOCAL ONLY). Screenshots to SHOTS (default /tmp/coaching-shots).
//   J1 a player applies to be listed as an independent coach (/coach/apply); status "In review"; not in the directory
//   J2 MatchSlot's queue lists it (admins only); the admin approves
//   J3 the coach is told; /coach/apply says listed; the workspace opens; the directory lists the coach with the town
//   J4 the coach adds a client, gets a link code; the player links with it on /lessons
//   J5 the coach creates a lesson for that client in the workspace; the player sees it on /lessons with price, Unpaid
//   J6 the coach marks it paid; the Money tab totals it; the player's line says Paid
//   J7 an overlapping lesson is refused with the overlap message
//   J8 lesson chat: the coach writes, the player sees it under Messages (Lesson, 1 unread) and replies; the coach sees the reply
//   J9 the directory filters: tennis + Bsharri finds the coach; padel does not
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const SHOTS = process.env.SHOTS ?? "/tmp/coaching-shots"; mkdirSync(SHOTS, { recursive: true });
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
const U = { coach: ID("f1"), admin: ID("f2"), player: ID("f3") };
q(`insert into auth.users (id, email) values ${Object.entries(U).map(([k, id]) => `('${id}', 'coach-${k}@e2e.test')`).join(", ")} on conflict do nothing`);
q(`update auth.users set email_confirmed_at = now() where id in (${Object.values(U).map((id) => `'${id}'`).join(", ")})`);
for (const [k, id] of Object.entries(U)) q(`update profiles set name = 'Coaching ${k}', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${id}'`);
q(`update profiles set roles = '{player,admin}' where id = '${U.admin}'`);
q(`set session_replication_role = replica; delete from coaches where profile_id = '${U.coach}'; delete from coach_applications where applicant = '${U.coach}'`);
const TOWN = q(`select id || '|' || district_code || '|' || (select governorate_code from districts d where d.code = t.district_code) from towns t where name_en = 'Tourza' limit 1`).split("|");

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => {});
async function ctx(who, vp = { width: 390, height: 844 }) {
  const c = await browser.newContext({ viewport: vp });
  if (who) await c.addCookies(await cookies(U[who]));
  const p = await c.newPage(); p.setDefaultTimeout(20000); return [c, p];
}
const go = async (p, path) => { await p.goto(`${WEB}${path}`, { waitUntil: "domcontentloaded" }); await p.waitForLoadState("networkidle").catch(() => {}); };
try {
  // J1
  const [cc, coach] = await ctx("coach");
  await go(coach, "/coach/apply");
  await coach.getByRole("button", { name: "Tennis" }).click();
  await coach.getByRole("button", { name: "Beginner" }).click();
  await coach.getByLabel("Governorate").selectOption(TOWN[2]);
  await coach.getByLabel("District").selectOption(TOWN[1]);
  await coach.getByLabel("Town").locator(`option[value="${TOWN[0]}"]`).waitFor({ state: "attached" });
  await coach.getByLabel("Town").selectOption(TOWN[0]);
  await coach.getByLabel(/Usual price/).fill("30");
  await coach.getByLabel(/WhatsApp number/).fill("+961 3 555 777");
  await coach.getByRole("checkbox").check();
  await coach.getByRole("button", { name: "Send to MatchSlot" }).click();
  await coach.getByTestId("coach-app-status").waitFor();
  const st = await coach.getByTestId("coach-app-status").innerText();
  await shot(coach, "J1-in-review");
  const inDir = q(`select count(*) from coaches where profile_id = '${U.coach}' and independent_at is not null`);
  check(/In review/.test(st) && inDir === "0", "J1 applied from the website: In review; not listed yet", st);

  // J2
  const [cp, player] = await ctx("player");
  await go(player, "/admin/coach-applications");
  const refused = /Admins only/.test(await player.locator("main").innerText());
  const [ca, admin] = await ctx("admin", { width: 1280, height: 900 });
  await go(admin, "/admin/coach-applications");
  const row = admin.locator("li", { hasText: "Coaching coach" }).first();
  await row.waitFor();
  await shot(admin, "J2-queue");
  await row.getByRole("button", { name: "Approve and list" }).click();
  await admin.waitForLoadState("networkidle").catch(() => {});
  await admin.getByText("Nothing here.").waitFor();
  const approved = q(`select count(*) from coaches where profile_id = '${U.coach}' and independent_at is not null`);
  check(refused && approved === "1", "J2 the queue is for admins only; the admin approves", `refused ${refused}, approved ${approved}`);

  // J3
  const told = q(`select count(*) from notifications where profile_id = '${U.coach}' and kind = 'coach_application'`);
  await go(coach, "/coach/apply");
  const listed = await coach.getByTestId("coach-approved").isVisible();
  await go(player, "/coaches");
  const dirText = await player.locator("main").innerText();
  await shot(player, "J3-directory");
  check(told === "1" && listed && /Coaching coach/.test(dirText), "J3 the coach is told and listed; the directory shows them", `told ${told}, listed ${listed}, directory: ${dirText.slice(0, 300)}`);

  // J4
  await go(coach, "/coach/workspace?tab=clients");
  await coach.getByLabel("Name", { exact: true }).fill("Coaching player");
  await coach.getByRole("button", { name: "Add client" }).click();
  await coach.getByTestId("coach-clients").getByText("Coaching player").waitFor();
  await coach.getByRole("button", { name: "Link to their MatchSlot account" }).click();
  const code = (await coach.getByRole("status").filter({ hasText: "valid 72 hours" }).locator("b").innerText()).trim();
  await shot(coach, "J4-clients");
  await go(player, "/lessons");
  await player.getByLabel("Code from your coach").fill(code);
  await player.getByRole("button", { name: "Link" }).click();
  await player.getByText(/Linked to Coaching coach/).waitFor();
  check(q(`select count(*) from coach_clients where profile_id = '${U.player}'`) === "1", "J4 the client is linked by the player with the coach's code");

  // J5
  const day = new Date(Date.now() + 3 * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Beirut" });
  await go(coach, "/coach/workspace?tab=calendar");
  await coach.getByRole("button", { name: "+ New lesson" }).click();
  await coach.getByLabel("Date", { exact: true }).fill(day);
  await coach.getByLabel("Start", { exact: true }).fill("17:00");
  await coach.getByLabel(/Price per person/).fill("30");
  await coach.getByLabel("Place", { exact: true }).fill("Tourza public court");
  await coach.getByRole("checkbox", { name: "Coaching player" }).check();
  await coach.getByRole("button", { name: "Save lesson" }).click();
  await coach.getByTestId("lesson-card").first().waitFor();
  await shot(coach, "J5-calendar");
  await go(player, "/lessons");
  const mine = await player.getByTestId("my-lessons").innerText();
  await shot(player, "J5-my-lessons");
  check(/17:00/.test(mine) && /\$30/.test(mine) && /Unpaid/.test(mine), "J5 the player sees the lesson at 17:00, $30, Unpaid", mine);

  // J6
  await go(coach, "/coach/workspace?tab=calendar");
  await coach.getByTestId("lesson-card").first().getByRole("button").first().click();
  await coach.getByRole("button", { name: "Mark paid" }).first().click();
  await coach.waitForLoadState("networkidle").catch(() => {});
  await coach.waitForTimeout(500);
  // the lesson's own day: the tab opens on the current month, and three days ahead is next month from the 29th on
  await go(coach, `/coach/workspace?tab=money&from=${day}&to=${day}`);
  const money = await coach.getByTestId("coach-money").innerText();
  await shot(coach, "J6-money");
  await go(player, "/lessons");
  const mine2 = await player.getByTestId("my-lessons").innerText();
  check(/Earned\s*\$30/.test(money) && /Collected\s*\$30/.test(money) && /Paid/.test(mine2) && !/Unpaid/.test(mine2), "J6 marked paid: Money totals it; the player's line says Paid", `${money} | ${mine2}`);

  // J7
  await go(coach, "/coach/workspace?tab=calendar");
  await coach.getByRole("button", { name: "+ New lesson" }).click();
  await coach.getByLabel("Date", { exact: true }).fill(day);
  await coach.getByLabel("Start", { exact: true }).fill("17:30");
  await coach.getByRole("button", { name: "Save lesson" }).click();
  await coach.getByRole("alert").filter({ hasText: /overlaps|went wrong/ }).waitFor().catch(() => {});
  const alert = await coach.getByRole("alert").first().innerText().catch(() => "");
  check(/overlaps another of your lessons/.test(alert), "J7 an overlapping lesson is refused with the overlap message", alert);
  await shot(coach, "J7-overlap");

  // J8
  const lessonId = q(`select l.id from lessons l join coaches c on c.id = l.coach_id where c.profile_id = '${U.coach}' and l.status = 'scheduled' order by l.created_at limit 1`);
  q(`update profiles set rules_accepted_at = now() where id in ('${U.coach}', '${U.player}')`);
  await go(coach, `/lessons/${lessonId}`);
  await coach.getByLabel("Message", { exact: true }).fill("See you at the court, bring water");
  await coach.getByRole("button", { name: "Send" }).click();
  await coach.getByTestId("lesson-chat").getByText("See you at the court, bring water").waitFor();
  await go(player, "/messages");
  const list = await player.getByTestId("lesson-chats").innerText();
  await go(player, `/lessons/${lessonId}`);
  await player.getByTestId("lesson-chat").getByText("See you at the court, bring water").waitFor();
  await player.getByLabel("Message", { exact: true }).fill("Thanks, see you");
  await player.getByRole("button", { name: "Send" }).click();
  await player.getByTestId("lesson-chat").getByText("Thanks, see you").waitFor();
  await shot(player, "J8-lesson-chat");
  await go(coach, `/lessons/${lessonId}`);
  const coachSees = await coach.getByTestId("lesson-chat").innerText();
  check(/Lesson/.test(list) && /1 unread|\b1\b/.test(list) && /Thanks, see you/.test(coachSees), "J8 lesson chat both ways; Messages lists it as a Lesson with 1 unread", list);

  // J9
  await go(player, `/coaches?sport=tennis&district=${TOWN[1]}`);
  const found = await player.getByTestId("coach-results").innerText().catch(() => "");
  await shot(player, "J9-directory");
  await go(player, "/coaches?sport=padel&q=Coaching");
  const none = await player.locator("main").innerText();
  check(/Coaching coach/.test(found) && /Independent/.test(found) && /No coach matches/.test(none), "J9 the directory finds the coach by sport and district; another sport does not", found);
} catch (e) {
  fails++; console.log(`FAIL journey stopped: ${e.message.split("\n")[0]}`);
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);

// Finding players, driven in Chrome through the real website and database API (see run.sh). Each step acts through
// the page and checks the database.
//   G1  an organiser posts a match on the club's board, approving each player
//   G2  another player asks to join; the request is pending, not a seat
//   G3  the organiser accepts; the player has a seat and is told
//   G4  the player writes in the match chat (agreeing to the community rules the first time); the organiser sees it
//   G5  a player outside the match sees no chat text and cannot post in it
//   G6  the player leaves; the organiser cancels the match
//   G7  a player with no name is asked for it at Join, comes back to the game, and is not joined on their behalf
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const ORG = "e2e00000-0000-4000-8000-000000000005", OUT = "e2e00000-0000-4000-8000-000000000007";
const JOIN = process.env.E2E_JOINER ?? "e2e00000-0000-4000-8000-000000000006";   // has not agreed to the rules yet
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
const TZ = q("select timezone from clubs where slug = 'batroun'");
const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 5 * 86400e3));
/** Click until the action has visibly happened (a click before hydration does nothing; each action here is guarded
 *  server-side, and `done` is checked in the database, so a repeated click cannot act twice). */
async function clickUntil(p, locator, done, what, { soft = false } = {}) {
  for (let i = 0; i < 4; i++) {
    await locator.click();
    for (let j = 0; j < 12; j++) { if (done()) return true; await p.waitForTimeout(250); }
  }
  if (soft) return false;   // the caller records this step as failed and stops
  throw new Error(`${what}: nothing happened`);
}

let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
async function as(sub) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies(await sessionCookies(sub));
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); current = p;
  return p;
}
try {
  // ---- G1 post -----------------------------------------------------------------------------------------------------
  const org = await as(ORG);
  await org.goto(`${WEB}/club/batroun/matches`, settled);
  await clickUntil(org, org.getByRole("button", { name: "Post a game" }), () => true, "open the form");
  const form = org.locator("form");
  await form.waitFor();
  await form.getByRole("button", { name: "Padel" }).click();
  await form.getByLabel("Date").fill(day);
  await form.getByLabel("Start time").fill("18:00");
  await form.getByRole("button", { name: "I approve each player" }).click();
  await form.getByPlaceholder(/Note \(optional\)/).fill("E2E friendly doubles");
  await form.getByRole("button", { name: "Post" }).click();
  await org.waitForURL((u) => /^\/matches\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 }).catch(() => {});
  const M = /^\/matches\/([0-9a-f-]{36})$/.exec(new URL(org.url()).pathname)?.[1];
  check(!!M, "G1a posting opens the new match's page", org.url());
  if (!M) throw new Error("no match");
  const row = q(`select m.organizer_id || ' ' || m.join_mode || ' ' || m.status || ' ' || to_char(m.start_at at time zone '${TZ}', 'YYYY-MM-DD HH24:MI') from matches m where m.id = '${M}'`);
  check(row === `${ORG} approval open ${day} 18:00`, "G1b the database has it: this organiser, approval needed, open, that day at 18:00", row);

  // ---- G2 ask to join ------------------------------------------------------------------------------------------------
  const join = await as(JOIN);
  await join.goto(`${WEB}/matches/${M}`, settled);
  const seat = () => q(`select coalesce((select status::text from match_players where match_id = '${M}' and profile_id = '${JOIN}'), '-')`);
  await clickUntil(join, join.getByRole("button", { name: "Ask to join" }), () => seat() !== "-", "ask to join", { soft: true });
  check(seat() === "pending", "G2 asking to join records a pending request, not a seat", seat());
  if (seat() !== "pending") throw new Error("no join request: the rest of the journey depends on it");

  // ---- G3 accept ---------------------------------------------------------------------------------------------------
  await org.bringToFront(); current = org;
  await org.goto(`${WEB}/matches/${M}`, settled);
  await clickUntil(org, org.getByRole("button", { name: "Accept" }), () => seat() === "accepted", "accept");
  check(seat() === "accepted", "G3a the organiser accepts: the player has a seat");
  check(q(`select count(*) from notifications where profile_id = '${JOIN}' and match_id = '${M}' and kind = 'join_accepted'`) === "1", "G3b the player is told (one notification)");

  // ---- G4 chat -----------------------------------------------------------------------------------------------------
  await join.bringToFront(); current = join;
  await join.goto(`${WEB}/matches/${M}`, settled);
  const box = join.getByLabel("Message", { exact: true });
  await box.fill("See you at six, I'll bring balls");
  await join.getByRole("button", { name: "Send" }).click();
  // the first message asks for the community rules once; the same text is then sent
  const agree = join.getByRole("button", { name: "I agree" });
  if (await agree.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    ok("G4a the first message asks the player to agree to the community rules");
    await agree.click();   // the page then sends the same message itself
  } else bad("G4a the first message asks the player to agree to the community rules");
  const sent = () => q(`select count(*) from match_messages where match_id = '${M}' and profile_id = '${JOIN}' and body = 'See you at six, I''ll bring balls'`);
  for (let i = 0; i < 20 && sent() !== "1"; i++) await join.waitForTimeout(250);
  check(sent() === "1", "G4b the message is stored once");
  check(q(`select rules_accepted_at is not null from profiles where id = '${JOIN}'`) === "t", "G4c the rules acceptance is recorded");
  await org.bringToFront(); current = org;
  await org.goto(`${WEB}/matches/${M}`, settled);
  check(await org.getByText("See you at six, I'll bring balls").count() > 0, "G4d the organiser sees the message");

  // ---- G5 an outsider ----------------------------------------------------------------------------------------------
  const out = await as(OUT);
  await out.goto(`${WEB}/matches/${M}`, settled);
  check(await out.getByText("See you at six, I'll bring balls").count() === 0, "G5a a player outside the match does not see the chat text");
  check(await out.getByLabel("Message", { exact: true }).count() === 0, "G5b and has no message box");
  check(q(`select count(*) from match_messages where match_id = '${M}' and profile_id = '${OUT}'`) === "0", "G5c nothing was posted by them");

  // ---- G6 leave, cancel --------------------------------------------------------------------------------------------
  await join.bringToFront(); current = join;
  await join.goto(`${WEB}/matches/${M}`, settled);
  await clickUntil(join, join.getByRole("button", { name: "Leave" }), () => seat() !== "accepted", "leave");
  check(seat() !== "accepted", `G6a the player leaves (${seat()})`);
  await org.bringToFront(); current = org;
  await org.goto(`${WEB}/matches/${M}`, settled);
  const manage = org.getByRole("button", { name: "Manage game ▾" });
  if (await manage.count()) await manage.click();
  org.once("dialog", (d) => d.accept());   // a browser confirm, if the page asks one
  await clickUntil(org, org.getByRole("button", { name: "Cancel the game" }).first(), () => q(`select status from matches where id = '${M}'`) === "cancelled", "cancel the game");
  check(q(`select status from matches where id = '${M}'`) === "cancelled", "G6b the organiser cancels the match");

  // ---- G7 the name rule (approved onboarding, 4 Dec) ----------------------------------------------------------------
  const NONAME = "e2e00000-0000-4000-8000-000000000009";
  const M7 = q(`insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode, note)
    select id, 'padel', '${ORG}', now() + interval '6 days', now() + interval '6 days 90 minutes', 3, 'open', 'open', 'E2E G7'
    from clubs where slug = 'batroun' returning id`).split("\n")[0];
  const nn = await as(NONAME);
  await nn.goto(`${WEB}/matches/${M7}`, settled);
  const askName = nn.getByRole("link", { name: "Add your name to join" });
  check(await askName.count() === 1 && await nn.getByRole("button", { name: "Join" }).count() === 0, "G7a with no name, Join is replaced by 'Add your name to join'");
  await askName.click();
  await nn.waitForURL((u) => u.pathname === "/profile", { timeout: 15000 }).catch(() => {});
  check(new URL(nn.url()).searchParams.get("next") === `/matches/${M7}`, "G7b the name step keeps the game as the destination", nn.url());
  await nn.getByLabel("Name").fill("Nina Noname");
  await nn.getByRole("button", { name: "Continue" }).click();
  await nn.waitForURL((u) => u.pathname === `/matches/${M7}`, { timeout: 15000 }).catch(() => {});
  check(new URL(nn.url()).pathname === `/matches/${M7}`, "G7c saving the name returns to the game", nn.url());
  check(q(`select coalesce(name, '-') from profiles where id = '${NONAME}'`) === "Nina Noname", "G7d the name is saved");
  check(q(`select count(*) from match_players where match_id = '${M7}' and profile_id = '${NONAME}'`) === "0", "G7e and nothing was joined on the player's behalf");
  await nn.waitForTimeout(500);
  check(await nn.getByRole("button", { name: "Join" }).count() === 1, "G7f the player now sees Join and taps it themselves");
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png";
  try {
    await current?.screenshot({ path: shot });
    const shown = await current?.locator("[role=dialog], [role=status], [role=alert]").allInnerTexts();
    console.log(`     screenshot: ${shot}; url ${current?.url()}; shown: ${(shown ?? []).join(" | ").replace(/\s+/g, " ").slice(0, 300)}`);
  } catch { /* the page is gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);

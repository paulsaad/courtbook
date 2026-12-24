// H2 (22 Dec, Paul: complete Arabic website support): every page of the website, as each kind of person, in Arabic
// (cookie ms_lang=ar; the website must be built with NEXT_PUBLIC_LOCALES=en,ar), at narrow phone widths (320 and 360 px; AR_SCAN_WIDTHS).
// LOCAL ONLY, after the journeys that create the data (route_access: a booking, a payment, a game; coaching: a coach,
// a client, a lesson, lesson chat; club_apply: an application). Run it as run.sh's E2E_HOOK:
//   NEXT_PUBLIC_LOCALES=en,ar JOURNEYS="route_access coaching club_apply" E2E_HOOK=supabase/tests/web_e2e/ar_scan.sh \
//     PSQL="sudo -u postgres psql" bash supabase/tests/web_e2e/run.sh
// FAILS on: a page not right to left; a page wider than the screen (sideways scroll) at 320 or 360 px; an English
// sentence or label left in a page (any visible text or placeholder/aria-label/title with an English word of 3+
// letters (two or more since 23 Dec: Aux found "or" left on the app's sign-in screen), outside user content (translate=no), names, brands, e-mail addresses and the legal pages, which are English
// by design until Paul reviews an Arabic version). AR_SCAN_REPORT=1 lists every leftover and exits 0 (discovery).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const REPORT = process.env.AR_SCAN_REPORT === "1";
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
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push(c); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "e2e-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const one = (sql) => q(sql).split("\n")[0] || null;
const P = "e2e00000-0000-4000-8000-000000000002";       // Rana, player (route_access's booking, payment, game)
const S = "e2e00000-0000-4000-8000-000000000001";       // desk of Batroun (manager)
const A = "e2e00000-0000-4000-8000-000000000011";       // admin
const C = "e2e00000-0000-4000-8000-0000000000f1";       // the coaching journey's coach
const CP = "e2e00000-0000-4000-8000-0000000000f3";      // the coaching journey's player (has a lesson and lesson chat)
const OWNER = one("select profile_id from club_staff s join clubs c on c.id = s.club_id where c.slug = 'batroun' and s.role = 'owner' limit 1");
const BOOKING = one(`select id from bookings where player_id = '${P}' and status = 'confirmed' order by start_at limit 1`);
const PAYMENT = one(`select id from bookings where player_id = '${P}' and hold_expires_at > now() order by created_at desc limit 1`);
const GAME = one(`select id from matches order by created_at desc limit 1`);
const COACH = one(`select id from coaches where profile_id = '${C}'`);
const LESSON = one(`select lesson_id from lesson_participants where player_id = '${CP}' limit 1`);
const APP = one("select id from club_applications order by created_at desc limit 1");

const pages = {
  anon: ["/", "/courts", "/club/batroun", "/club/batroun/info", "/for-clubs", "/for-coaches", "/levels", "/login", "/support", "/delete-account", "/age"],
  player: ["/", "/courts", "/club/batroun", "/club/batroun/coaches", "/club/batroun/matches", "/coaches", COACH && `/coaches/${COACH}`, "/play",
    BOOKING && `/bookings/${BOOKING}`, PAYMENT && `/pay/${PAYMENT}`, GAME && `/matches/${GAME}`, "/me", "/profile", "/profile/blocked", "/notifications",
    "/messages", "/lessons", "/coach/apply", "/for-clubs/apply", "/for-clubs/applications"],
  other: [],   // Omar: has a padel level (the level sheet)
  coachplayer: ["/lessons", LESSON && `/lessons/${LESSON}`, "/messages"],
  coach: ["/coach", "/coach/workspace", "/coach/apply", "/messages", "/notifications"],
  desk: ["/staff/batroun", "/staff/batroun/bookings", "/staff/batroun/customers", "/staff/batroun/hours", "/staff/batroun/overview",
    "/staff/batroun/money", "/staff/batroun/reports", "/staff/batroun/settings", "/staff/batroun/team", "/staff/batroun/setup", "/details"],
  owner: OWNER ? ["/staff/batroun/payments", "/staff/batroun/team", "/staff/batroun/money"] : [],
  admin: ["/admin", "/admin/clubs", "/admin/clubs/batroun", "/admin/applications", APP && `/admin/applications/${APP}`, "/admin/coach-applications",
    "/admin/payments", "/admin/reports", "/admin/deletions", "/admin/notices", "/admin/photos", "/admin/sports"],
};
// dialogs, sheets and validation messages: opened or provoked without saving anything (each step only opens, types or
// submits an incomplete form the website refuses before it reaches the database)
const ACTIONS = {
  anon: [
    { name: "login with no e-mail", path: "/login", steps: [(p) => p.locator("form button:not([type=button])").first().click()] },
    { name: "login with a malformed e-mail", path: "/login", steps: [(p) => p.locator("input[type=email]").first().fill("not-an-email"), (p) => p.locator("form button:not([type=button])").first().click()] },
  ],
  player: [
    { name: "booking sheet", path: "/club/batroun", steps: [(p) => p.locator("button[aria-pressed=false]:not([disabled])").first().click()] },
    { name: "coach application, empty", path: "/coach/apply", steps: [(p) => p.locator("form button:not([type=button])").first().click()] },
    { name: "profile editing", path: "/profile", steps: [(p) => p.locator("main button.btn-secondary.flex-1").first().click()] },
  ],
  other: [
    { name: "level sheet", path: "/profile", steps: [(p) => p.locator("main button.chip.gap-2").first().click()] },
  ],
  coachplayer: [
    { name: "club application, step 1 empty", path: "/for-clubs/apply", steps: [(p) => p.locator("form button:not([type=button])").first().click()] },
  ],
  coach: [
    { name: "new lesson form", path: "/coach/workspace", steps: [(p) => p.locator("button:has-text('+')").first().click()] },
    { name: "new lesson, saved empty", path: "/coach/workspace", steps: [(p) => p.locator("button:has-text('+')").first().click(), (p) => p.locator("form button:not([type=button])").first().click()] },
  ],
  desk: [
    { name: "new booking sheet", path: "/staff/batroun", steps: [(p) => p.locator("button[aria-label^='أضف حجزاً'], button[aria-label^='Add booking']").first().click()] },
    { name: "new booking, saved empty", path: "/staff/batroun", steps: [(p) => p.locator("button[aria-label^='أضف حجزاً'], button[aria-label^='Add booking']").first().click(), (p) => p.locator("[role=dialog] button[type=submit], form button:not([type=button])").first().click()] },
  ],
};
q("update profiles set sports = '{padel}' where id = 'e2e00000-0000-4000-8000-000000000005' and sports = '{}'");   // a sport chip for the level sheet
const who = { anon: null, player: P, other: "e2e00000-0000-4000-8000-000000000005", coachplayer: CP, coach: C, desk: S, owner: OWNER, admin: A };

// what may stay Latin in an Arabic page: names of people, clubs, towns and products, e-mail addresses, web addresses,
// money and time abbreviations; anything else with an English word of 3+ letters is a leftover
const FIXTURE_NAMES = q(`select string_agg(distinct w, '|') from (
  select regexp_split_to_table(coalesce(name, ''), '\\s+') w from profiles union all select regexp_split_to_table(name, '\\s+') from clubs
  union all select regexp_split_to_table(name, '\\s+') from courts union all select regexp_split_to_table(coalesce(name_en, ''), '\\s+') from towns
  union all select regexp_split_to_table(coalesce(name, ''), '\\s+') from coach_clients) x where w ~ '^[A-Za-z]{3,}$'`).split("|").filter(Boolean);
const BRANDS = ["MatchSlot", "Google", "Apple", "WhatsApp", "Visa", "Mastercard", "Whish", "OMT", "Areeba", "Instagram", "Facebook", "Sentry",
  "Supabase", "Vercel", "Maps", "Enter", "Expo", "iPhone", "Android", "iOS", "PDF", "CSV", "USD", "LBP", "OpenStreetMap", "OpenFreeMap", "Rehearsal", "Onboard", "Tester", "Desk",
  "Route", "Other", "Club", "Court"];   // the last ones only as parts of fixture names ("Other Club", "Route court")
const keep = new Set([...FIXTURE_NAMES, ...BRANDS].map((w) => w.toLowerCase()));
// content the fixtures typed (club descriptions, addresses, block reasons, photo captions): user content stays as written
const CONTENT = [/^A friendly club\.$/, /^Gate on the main road\.$/, /Main road/, /^Port road \d+$/, /The gate is behind the bakery/, /Now Playing/,
  /\brace-\d+\b/, /\bshot \d+\b/, /^route test$/, /instagram\.com\//, /^Nadim Harb$/, /^Same Name$/, /maintenance/, /^Asia\/Beirut$/,
  /^English$/, /Tourza public court/, /Coaching coach/, /^verified: [a-z_]+;/, /^[0-9A-F]{8}$/,   // the language switch names English in English, as every language switch does
  /Onboard Rehearsal/];

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const leftovers = new Map();   // text → set of pages
const scanned = [];
try {
  for (const [kind, list] of Object.entries(pages)) {
    if (kind !== "anon" && !who[kind]) { console.log(`     (no ${kind} in this database: skipped)`); continue; }
    for (const width of (process.env.AR_SCAN_WIDTHS ?? "320,360").split(",").map(Number)) {
      const ctx = await browser.newContext({ viewport: { width, height: 780 } });
      await ctx.addCookies([{ name: "ms_lang", value: "ar", url: WEB }, ...(who[kind] ? await cookies(who[kind]) : [])]);
      const page = await ctx.newPage(); page.setDefaultTimeout(20000);
      for (const path of list.filter(Boolean)) {
        await page.goto(`${WEB}${path}`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForFunction(() => !document.documentElement.classList.contains("i18n-pending"), null, { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(400);
        await look(page, kind, path, width);
      }
      for (const act of (ACTIONS[kind] ?? [])) {
        await page.goto(`${WEB}${act.path}`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForFunction(() => !document.documentElement.classList.contains("i18n-pending"), null, { timeout: 5000 }).catch(() => {});
        let done = true;
        for (const step of act.steps) {
          try { await step(page); await page.waitForTimeout(600); } catch (e) { done = false; console.log(`     (${act.name}: step not possible here: ${String(e.message ?? e).split("\n")[0].slice(0, 120)})`); break; }
        }
        check(done, `${kind} ${act.name}: the interaction ran`);
        await look(page, kind, `${act.path} [${act.name}]`, width);
      }
      await ctx.close();
    }
  }
} finally { await browser.close(); }
async function look(page, kind, path, width) {
        const where = new URL(page.url()).pathname;
        await page.evaluate(() => document.fonts.ready).catch(() => {});
        const r = await page.evaluate(() => {
          const out = [];
          const hidden = (el) => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden") return true; if (e.closest("[translate=no],[data-no-translate],script,style,noscript,code,pre,textarea")) return true; } return false; };
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n; (n = w.nextNode());) { const t = n.nodeValue.replace(/\s+/g, " ").trim(); if (/[A-Za-z]{2}/.test(t) && n.parentElement && !hidden(n.parentElement)) out.push(t); }
          for (const el of document.querySelectorAll("[placeholder],[aria-label],[title],img[alt]")) {
            if (el.closest("[translate=no],[data-no-translate]")) continue;
            for (const a of ["placeholder", "aria-label", "title", "alt"]) { const v = el.getAttribute(a); if (v && /[A-Za-z]{2}/.test(v)) out.push(`[${a}] ${v}`); }
          }
          for (const el of document.querySelectorAll("option")) { const t = el.textContent.trim(); if (/[A-Za-z]{2}/.test(t) && !el.closest("[translate=no]")) out.push(`[option] ${t}`); }
          // 23 Dec: times, ranges and amounts must READ left to right (start time at the left, "$" before the digits), in
          // every visible text outside user content; measured from the rendered glyph positions, not from the characters
          const backwards = [];
          const rg = document.createRange();
          const xOf = (node, i, len) => { rg.setStart(node, i); rg.setEnd(node, i + len); const c = rg.getClientRects()[0]; return c ? c.left : null; };
          // an element's adjacent text nodes read as one ("08:00" "–" "23:00" from {open}–{close}): measured across them
          const at = (group, off) => { for (const n of group) { if (off < n.length) return [n, off]; off -= n.length; } return null; };
          const xAt = (group, off, len) => { const p = at(group, off), q = at(group, off + len - 1); if (!p || !q) return null; rg.setStart(p[0], p[1]); rg.setEnd(q[0], q[1] + 1); const c = rg.getClientRects()[0]; return c ? c.left : null; };
          for (const el of document.body.querySelectorAll("*")) {
            if (hidden(el)) continue;
            let group = [];
            const groups = [];
            for (const c of el.childNodes) { if (c.nodeType === 3) group.push(c); else if (group.length) { groups.push(group); group = []; } }
            if (group.length) groups.push(group);
            for (const g of groups) {
              const v = g.map((n) => n.nodeValue).join("");
              for (const m of v.matchAll(/(\d{1,2}(?::\d{2})?)[\u2060 \u2066\u2069]*–[\u2060 \u2066\u2069]*(\d{1,2}(?::\d{2})?)(?![\d:])/g)) {
                if (/\d$/.test(v.slice(0, m.index).replace(/[\u2066\u2069]/g, ""))) continue;
                const x1 = xAt(g, m.index, m[1].length), x2 = xAt(g, m.index + m[0].length - m[2].length, m[2].length);
                if (x1 !== null && x2 !== null && !(x1 < x2)) backwards.push(`${m[0]} in “${v.trim().slice(0, 60)}”`);
              }
              for (const m of v.matchAll(/\$(\d)/g)) {
                const x1 = xAt(g, m.index, 1), x2 = xAt(g, m.index + 1, 1);
                if (x1 !== null && x2 !== null && !(x1 < x2)) backwards.push(`$${m[1]}… in “${v.trim().slice(0, 60)}”`);
              }
            }
          }
          // the bottom tab bar: every label on one line, never cut (the app's rule)
          const cut = [...document.querySelectorAll("nav.fixed a")].filter((a) => a.scrollWidth > a.clientWidth + 1 || [...a.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim() && (() => { rg.selectNodeContents(c); return rg.getClientRects().length > 1; })())).map((a) => a.textContent.trim());
          // the face: IBM Plex Sans Arabic on an Arabic page (Paul, 23 Dec), loaded (not a system fallback)
          const face = getComputedStyle(document.body).fontFamily.split(",")[0].replace(/["']/g, "").trim();
          const faceLoaded = [...document.fonts].some((f) => f.family.replace(/["']/g, "") === "IBM Plex Sans Arabic" && f.status === "loaded");
          // the widest element past the page edge, to name the cause when the page scrolls sideways
          let wide = "";
          if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) {
            let worst = 0;
            const clipped = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX)) return true; } return false; };
            for (const el of document.body.querySelectorAll("*")) {
              const b = el.getBoundingClientRect(); const past = Math.max(-b.left, b.right - document.documentElement.clientWidth);
              if (b.width > 0 && past > worst && !clipped(el)) { worst = past; wide = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} “${(el.textContent || "").trim().slice(0, 40)}” ${Math.round(b.width)}px`; }
            }
          }
          // 24 Dec (WS10): what a person types into an email, phone, number, date or time field is Latin or digits; it must
          // run left to right (dir=ltr or direction ltr), or "name@mail.com" and "+961 70…" come out scrambled while typing.
          // Fields that hold their own text stay right to left. Measured on the visible fields only.
          // Digits alone (numeric, decimal, number fields) read correctly either way, so those may follow the page.
          const ltrKinds = new Set(["email", "tel", "url", "password"]);
          const typedWrong = [...document.querySelectorAll("input")].filter((el) => !hidden(el) && el.getBoundingClientRect().width > 0
              && (ltrKinds.has(el.type) || /^(tel|email|url)$/.test(el.inputMode || ""))
              && getComputedStyle(el).direction !== "ltr")
            .map((el) => `${el.type}${el.inputMode ? "/" + el.inputMode : ""} ${el.name || el.id || el.getAttribute("aria-label") || ""}`.trim());
          // a field or button wider than the page (cut at the edge)
          // (a control inside a strip that scrolls or clips sideways, like the day picker, is meant to run past the edge)
          const inStrip = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX)) return true; } return false; };
          const tooWide = [...document.querySelectorAll("input,select,textarea,button")].filter((el) => !hidden(el) && !inStrip(el)).filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > document.documentElement.clientWidth + 1 || b.left < -1); })
            .map((el) => `${el.tagName.toLowerCase()} “${(el.textContent || el.getAttribute("aria-label") || el.name || "").trim().slice(0, 30)}”`);
          return { typedWrong, tooWide, wide, out, backwards, cut, face, faceLoaded, dir: document.documentElement.dir, lang: document.documentElement.lang, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
        });
        const legal = /^\/(privacy|terms|delete-account|support)$/.test(where);
        const english = legal ? [] : r.out.filter((t) => {
          const words = t.replace(/^\[\w+(-\w+)?\] /, "").replace(/Asia\/Beirut|\S+@\S+|https?:\/\/\S+|…\/\w+\/…|\b[\w.-]+\.(app|com|lb|org)\b/g, "").match(/[A-Za-z]{3,}/g) ?? [];
          if (CONTENT.some((re) => re.test(t.replace(/^\[\w+(-\w+)?\] /, "")))) return false;
          // 24 Dec (WS10): the hour unit is one letter ("1 h", "$15/h") and was missed by the two-letter rule
          if (/\d h(?![A-Za-z])|\/h(?![A-Za-z])/.test(t)) return true;
          return words.some((w) => !keep.has(w.toLowerCase()));
        });
        for (const t of english) { if (!leftovers.has(t)) leftovers.set(t, new Set()); leftovers.get(t).add(`${kind} ${path}`); }
        scanned.push(`${kind} ${path} → ${where}: ${english.length} English`);
        check(r.dir === "rtl" && r.lang === "ar", `${kind} ${path}: Arabic, right to left`, `${r.lang} ${r.dir} at ${where}`);
        check(r.sw <= r.cw + 1, `${kind} ${path}: no sideways scroll at ${width} px`, `${r.sw} > ${r.cw} ${r.wide}`);
        check(r.backwards.length === 0, `${kind} ${path}: times, ranges and amounts read left to right`, r.backwards.slice(0, 6).join(" ‖ "));
        check(r.cut.length === 0, `${kind} ${path}: tab labels on one line, not cut`, r.cut.join(" ‖ "));
        check(r.typedWrong.length === 0, `${kind} ${path}: typed email, phone, numbers and dates run left to right`, r.typedWrong.slice(0, 6).join(" ‖ "));
        check(r.tooWide.length === 0, `${kind} ${path}: fields and buttons inside the page at ${width} px`, r.tooWide.slice(0, 6).join(" ‖ "));
        if (process.env.AR_SHOTS) await page.screenshot({ path: `${process.env.AR_SHOTS}/${width}-${kind}-${(path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home").slice(0, 60)}.png` }).catch(() => {});
        check(r.face === "IBM Plex Sans Arabic" && r.faceLoaded, `${kind} ${path}: Arabic face IBM Plex Sans Arabic`, `${r.face} loaded=${r.faceLoaded}`);
        if (!REPORT) check(english.length === 0, `${kind} ${path}: no English text left`, english.slice(0, 6).join(" ‖ "));
}
const lines = [...leftovers].sort((a, b) => b[1].size - a[1].size).map(([t, s]) => `${s.size}\t${t}\t${[...s].slice(0, 3).join(", ")}`);
writeFileSync("/tmp/ar_scan_leftovers.tsv", lines.join("\n") + "\n");
writeFileSync("/tmp/ar_scan_pages.txt", scanned.join("\n") + "\n");
console.log(`     ${leftovers.size} distinct English texts left on ${scanned.length} pages (/tmp/ar_scan_leftovers.tsv)`);
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);

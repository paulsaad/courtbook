// Website visual design v1: ACTUAL renders of the real build (next build + next start) against the local scratch API with
// throwaway fixtures (run by visual_snap.sh, the same local setup as preview.sh). Two outputs, both LOCAL:
//   1. screenshots, phone 390 x 844 (full page) and desktop 1440 x 900 (full page), in SNAP_DIR/shots;
//   2. a clickable static snapshot of the same pages in SNAP_DIR/site: each page's HTML as rendered in Chrome, scripts
//      removed, its own CSS, fonts and images saved beside it, links between captured pages kept. The same HTML answers
//      to the window width (phone tab bar below 1024 px, desktop bar from 1024 px), so one snapshot serves both.
// Nothing reaches staging or live.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const OUT = process.env.SNAP_DIR ?? "/tmp/matchslot-visual";
const SHOTS = path.join(OUT, "shots"), SITE = path.join(OUT, "site");
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync(path.join(SITE, "a"), { recursive: true });
const ids = JSON.parse(process.env.PREVIEW_IDS ?? "{}");

async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub.slice(-4)}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "preview-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}

// [key, title, who, path, action, restyled]
const PAGES = [
  ["home-out", "Home, signed out", null, "/", null, true],
  ["signin", "Sign in", null, "/login", null, true],
  ["signin-code", "Sign in: email code", null, "/login", "code", true],
  ["age", "First sign-in: 18+", "fresh", "/age", null, true],
  ["under18", "Under 18", "fresh", "/age", "under18", true],
  ["home", "Home, signed in", "player", "/", null, true],
  ["home-menu", "Desktop account menu", "player", "/", "menu", true],
  ["profile", "Profile", "player", "/profile", null, true],
  ["profile-new", "Profile, new account (no name)", "fresh", "/profile", null, true],
  ["name-step", "Name step (asked at Join or Post)", "fresh", `/profile?next=${encodeURIComponent(`/matches/${ids.match}`)}`, null, true],
  ["courts", "Courts", "player", "/courts", null, true],
  ["home-scrolled", "Fixed navigation: Home scrolled", "player", "/", "scroll", true],
  ["club-scrolled", "Fixed navigation: club grid scrolled", "player", "/club/batroun", "scroll", true],
  ["club-slot", "Booking 1: choose a time", "player", "/club/batroun", "slot", true],
  ["details", "Booking 2: details (first booking)", "fresh", "/details?next=%2Fclub%2Fbatroun", null, true],
  ["booked", "Booking 3: confirmed", "joe", "/club/batroun", "reserve", true],
  ["cancel", "Booking 4: cancel", "player", `/bookings/${ids.booking}`, "cancel", true],
  ["club", "Club", "player", "/club/batroun", null, true],
  ["play", "Find a game", "player", "/play", null, true],
  ["game", "Game", "player", `/matches/${ids.match}`, null, true],
  ["bookings", "Bookings", "player", "/me", null, true],
  ["booking", "Booking", "player", `/bookings/${ids.booking}`, null, true],
  ["booking-noprice", "Booking made at the club, no price", "player", `/bookings/${ids.noprice}`, null, true],
  ["booking-fee", "Booking with a booking fee paid online", "player", "/bookings/e2e0f000-0000-4000-8000-000000000001", null, true],
  ["notifications", "Notifications", "player", "/notifications", null, true],
  ["coaches", "Coaches", "player", "/coaches", null, true],
];
const WHO = { player: ids.player, fresh: "e2e00000-0000-4000-8000-000000000003", joe: "e2e00000-0000-4000-8000-000000000006" };
const linkTarget = new Map();   // "who|path" -> key, for links between captured pages
for (const [key, , who, p, action] of PAGES) if (!action) linkTarget.set(`${who ?? ""}|${p}`, key);

const assets = new Map();   // url (path+query) -> local file under site/a
function localName(u) {
  const url = new URL(u, WEB);
  const ext = (url.pathname.match(/\.(css|woff2?|ttf|png|jpe?g|webp|svg|ico|avif)$/i)?.[1] ?? (url.pathname.startsWith("/_next/image") ? "img" : "bin")).toLowerCase();
  return `a/${crypto.createHash("sha1").update(url.pathname + url.search).digest("hex").slice(0, 16)}.${ext}`;
}

async function act(page, action) {
  if (action === "code") { await page.fill('input[type="email"]', "player@example.com"); await page.evaluate(() => {}); }
  if (action === "under18") await page.getByText("No, I am under 18").click();
  if (action === "menu") await page.locator('header button[aria-haspopup="menu"]').click();
  if (action === "slot" || action === "reserve") {
    // a free evening time when there is one (the grid scrolls to it), otherwise the first free time
    const free = page.locator('button[aria-label$=", free"]');
    // 8 Dec: late in Beirut's evening today has no free time left (every slot has passed), and the run timed out
    // waiting for one: the grid then shows tomorrow (?date=), which always has free times
    if (!(await free.count())) {
      const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(new Date(Date.now() + 86400000));
      await page.goto(`${page.url().split("?")[0]}?date=${tomorrow}`, { waitUntil: "networkidle", timeout: 45000 });
      await page.waitForTimeout(500);
    }
    const evening = page.locator('button[aria-label*=", 19:00, free"], button[aria-label*=", 20:00, free"]');
    await ((await evening.count()) ? evening.first() : free.first()).click();
    await page.getByRole("dialog", { name: "Book this time" }).waitFor();
  }
  if (action === "reserve") {
    await page.getByRole("dialog", { name: "Book this time" }).getByRole("button", { name: /^Reserve/ }).click();
    await page.waitForURL(/\/bookings\//, { timeout: 20000 }).catch(async (e) => {
      await page.screenshot({ path: path.join(OUT, "reserve-failed.png") });
      console.error("reserve did not open the booking:", (await page.getByRole("dialog").allInnerTexts()).join(" | ").slice(0, 400));
      throw e;
    });
    await page.waitForLoadState("networkidle");
  }
  if (action === "cancel") await page.getByRole("button", { name: "Cancel booking" }).click();
  if (action === "scroll") { await page.evaluate(() => window.scrollTo(0, 1100)); await page.waitForTimeout(400); }
  await page.waitForTimeout(300);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const index = [];
try {
  for (const [key, title, who, p, action, restyled] of PAGES) {
    for (const vp of ["mobile", "desktop"]) {
      const v = vp === "mobile" ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
      if (action === "menu" && vp === "mobile") continue;   // the account menu is the desktop bar's
      const ctx = await browser.newContext(v);
      if (who) await ctx.addCookies(await sessionCookies(WHO[who]));
      const page = await ctx.newPage();
      const got = [];
      page.on("response", async (r) => {
        const u = r.url(); if (!u.startsWith(WEB)) return;
        const t = r.request().resourceType();
        if (["stylesheet", "font", "image"].includes(t)) { try { got.push([u, await r.body(), t]); } catch {} }
      });
      // the code step is shown by the page after "Email me a sign-in code"; locally there is no mail server, so the
      // request is answered here as the auth server would (an empty 200) and nothing is sent
      if (action === "code") await page.route("**/auth/v1/otp**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
      const res = await page.goto(`${WEB}${p}`, { waitUntil: "networkidle", timeout: 45000 });
      await page.waitForTimeout(500);
      if (action === "code") { await page.fill('input[type="email"]', "player@example.com"); await page.getByText("Email me a sign-in code").click(); await page.waitForTimeout(600); }
      else if (action) await act(page, action);
      // a full-page desktop capture starts from the top, so the fixed bar is drawn where a person sees it (an action such
      // as choosing a time can scroll the window, and a full-page capture draws fixed parts at the current scroll offset)
      if (action !== "scroll" && vp === "desktop") { await page.evaluate(() => window.scrollTo(0, 0)); await page.mouse.move(1, 1); await page.waitForTimeout(300); }
      // a scrolled view is the viewport itself: it shows what stays fixed (the bars) over the moved content
      await page.screenshot({ path: path.join(SHOTS, `${key}-${vp}.png`), fullPage: action !== "scroll" });
      if (vp === "desktop") {
        for (const [u, body] of got) { const n = localName(u); assets.set(new URL(u).pathname + new URL(u).search, n); fs.writeFileSync(path.join(SITE, n), body); }
        // the rendered page: no scripts; captured links point at captured pages
        let html = await page.evaluate(() => {
          document.querySelectorAll("script, link[rel=preload], link[rel=modulepreload], next-route-announcer, nextjs-portal").forEach((e) => e.remove());
          document.querySelectorAll("img[srcset]").forEach((i) => { i.setAttribute("src", i.currentSrc || i.src); i.removeAttribute("srcset"); i.removeAttribute("sizes"); });
          return "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
        });
        const origin = WEB.replace(/\/$/, "");
        html = html.replaceAll(origin, "");
        html = html.replace(/(href|src)="(\/[^"]*)"/g, (m, attr, raw) => {
          const u = raw.replaceAll("&amp;", "&");
          const a = assets.get(u);
          if (a) return `${attr}="${a}"`;
          if (attr === "href") {
            const k = linkTarget.get(`${who ?? ""}|${u.split("#")[0].split("?")[0]}`) ?? linkTarget.get(`|${u.split("#")[0].split("?")[0]}`);
            return k ? `href="${k}.html"` : `href="#" data-not-captured="${u}"`;
          }
          return m;
        });
        html = html.replace(/action="[^"]*"/g, 'action="#" onsubmit="return false"');
        html = html.replace("</head>", '<style>[data-not-captured]{cursor:not-allowed}</style><meta name="robots" content="noindex"></head>');
        fs.writeFileSync(path.join(SITE, `${key}.html`), html);
      }
      index.push({ key, title, vp, who: who ?? "signed out", path: p, action, restyled, status: res?.status(), final: new URL(page.url()).pathname });
      await ctx.close();
    }
  }
  // CSS files may point at fonts and images by absolute path: rewrite to the saved copies (same folder)
  for (const f of fs.readdirSync(path.join(SITE, "a")).filter((f) => f.endsWith(".css"))) {
    const fp = path.join(SITE, "a", f);
    let css = fs.readFileSync(fp, "utf8");
    css = css.replace(/url\((['"]?)(\/[^)'"]+)\1\)/g, (m, q, u) => { const a = assets.get(u); return a ? `url(${q}${a.slice(2)}${q})` : m; });
    fs.writeFileSync(fp, css);
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index, null, 1));
console.log(JSON.stringify(index.map((i) => [i.key, i.vp, i.status, i.final])));

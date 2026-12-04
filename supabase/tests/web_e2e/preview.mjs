// Website preview screenshots for visual acceptance (#190 rebrand). ACTUAL renders: the real website build (`next build`
// + `next start`) in Chrome, against the local scratch API with throwaway fixtures (preview.sh). Nothing reaches staging
// or live. Each screenshot is a real page at a real viewport. The icon sheet shows the real icon files; the launcher
// mask shapes on it are a SIMULATION (CSS masks), labelled as such on the sheet itself.
//   called by supabase/tests/web_e2e/preview.sh; output in PREVIEW_DIR (default /tmp/matchslot-preview)
import fs from "node:fs";
import { createRequire } from "node:module";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const OUT = process.env.PREVIEW_DIR ?? "/tmp/matchslot-preview";
fs.mkdirSync(OUT, { recursive: true });
const ids = JSON.parse(process.env.PREVIEW_IDS ?? "{}");

async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "preview-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}

const VIEWPORTS = { mobile: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, desktop: { width: 1440, height: 900, deviceScaleFactor: 1 } };
const SHOTS = [
  // [file, who, path, viewports]
  ["01-home-signed-out", null, "/", ["mobile", "desktop"]],
  ["02-sign-in", null, "/login", ["mobile", "desktop"]],
  ["03-club-page", null, "/club/batroun", ["mobile", "desktop"]],
  ["04-home-signed-in", "player", "/", ["mobile", "desktop"]],
  ["05-play-games", "player", "/play", ["mobile", "desktop"]],
  ["06-courts", "player", "/courts", ["mobile", "desktop"]],
  ["07-booking", "player", `/bookings/${ids.booking}`, ["mobile", "desktop"]],
  ...(ids.fees ? [
    // #199 evidence inside the ticket: the fee from each booking's own payment record (the club is back at the desk)
    ["07b-booking-fee-kept", "player", "/bookings/e2e0f000-0000-4000-8000-000000000001", ["mobile", "desktop"]],
    ["07c-booking-club-cancelled-fee-owed-back", "player", "/bookings/e2e0f000-0000-4000-8000-000000000002", ["mobile", "desktop"]],
  ] : []),
  ["08-game", "player", `/matches/${ids.match}`, ["mobile", "desktop"]],
  ["09-club-games", "player", "/club/batroun/matches", ["mobile"]],
  ["10-profile", "player", "/profile", ["mobile"]],
  ["11-staff-calendar", "staff", `/staff/batroun?date=${ids.day}`, ["desktop", "mobile"]],
  ["12-admin-home", "admin", "/admin", ["desktop", "mobile"]],
  ["13-admin-deletions", "admin", "/admin/deletions", ["desktop"]],
  // the full acceptance set (overnight 4 Dec): every remaining major screen, mobile and desktop where it matters
  ["15-bookings-list", "player", "/bookings", ["mobile", "desktop"]],
  ["16-notifications", "player", "/notifications", ["mobile"]],
  ["17-club-info", null, "/club/batroun/info", ["mobile"]],
  ["18-support", null, "/support", ["mobile", "desktop"]],
  ["19-privacy", null, "/privacy", ["mobile"]],
  ["20-terms", null, "/terms", ["mobile"]],
  ["21-delete-account-page", null, "/delete-account", ["mobile"]],
  ["22-staff-club-settings", "staff", "/staff/batroun/settings", ["desktop", "mobile"]],
  ["23-staff-payments", "staff", "/staff/batroun/payments", ["desktop"]],
  ["24-admin-sports", "admin", "/admin/sports", ["desktop", "mobile"]],
  ["25-admin-photos", "admin", "/admin/photos", ["desktop", "mobile"]],
  ["26-admin-payments", "admin", "/admin/payments", ["desktop", "mobile"]],
  ["27-admin-reports", "admin", "/admin/reports", ["desktop"]],
  ["28-admin-club", "admin", "/admin/clubs/batroun", ["desktop"]],
];
const WHO = { player: ids.player, staff: ids.staff, admin: ids.admin };

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const index = [];
try {
  for (const [file, who, path, vps] of SHOTS) {
    for (const vp of vps) {
      const ctx = await browser.newContext({ viewport: { width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height }, deviceScaleFactor: VIEWPORTS[vp].deviceScaleFactor, isMobile: !!VIEWPORTS[vp].isMobile, hasTouch: !!VIEWPORTS[vp].hasTouch });
      if (who) await ctx.addCookies(await sessionCookies(WHO[who]));
      const page = await ctx.newPage();
      const res = await page.goto(`${WEB}${path}`, { waitUntil: "networkidle", timeout: 30000 }).catch((e) => ({ status: () => `error ${e.message.slice(0, 60)}` }));
      await page.waitForTimeout(400);
      const name = `${file}-${vp}.png`;
      await page.screenshot({ path: `${OUT}/${name}`, fullPage: vp === "mobile" });
      const final = new URL(page.url()).pathname;
      index.push({ name, who: who ?? "signed out", path, final, status: typeof res?.status === "function" ? res.status() : "?" });
      if (file === "11-staff-calendar" && vp === "mobile") {
        // review 3 Dec: the desk calendar on a phone: the court columns scroll sideways and stay readable. Scroll the
        // widest sideways-scrolling area to its right end and record what a desk person can reach (actual render).
        const m = await page.evaluate(() => {
          const els = [...document.querySelectorAll("*")].filter((e) => e.scrollWidth > e.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowX));
          const el = els.sort((a, b) => b.scrollWidth - a.scrollWidth)[0];
          if (!el) return { scrollable: false };
          const before = el.scrollLeft; el.scrollLeft = el.scrollWidth;
          return { scrollable: true, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, moved: el.scrollLeft - before, headersVisible: [...el.querySelectorAll("div")].map((d) => d.textContent ?? "").filter((t) => /^Tennis \d/.test(t)).length };
        });
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/11b-staff-calendar-mobile-scrolled-right.png` });
        index.push({ name: "11b-staff-calendar-mobile-scrolled-right.png", who, path, final, status: "actual render after sideways scroll", measured: m });
        console.log(`11b-staff-calendar-mobile-scrolled-right.png  ${JSON.stringify(m)}`);
      }
      console.log(`${name}  ${who ?? "signed out"}  ${path} → ${final}  [${index.at(-1).status}]`);
      await ctx.close();
    }
  }
  // the real icon files on one sheet; the mask shapes are a CSS simulation of launchers, said so on the sheet
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 700 } });
  const page = await ctx.newPage();
  const img = (src, size, style = "") => `<figure><img src="${WEB}${src}" width="${size}" height="${size}" style="${style}"><figcaption>${src} · ${size}px shown</figcaption></figure>`;
  await page.setContent(`<!doctype html><html><body style="font:14px Inter,system-ui;background:#F7F8F5;margin:24px">
    <h2>Icons: the actual files served by this build</h2>
    <div style="display:flex;gap:24px;align-items:flex-end;flex-wrap:wrap">
      ${img("/favicon.ico", 16)}${img("/favicon.ico", 32)}${img("/icon.png", 64)}${img("/icons/apple-touch-icon.png", 180)}${img("/icons/icon-192.png", 192)}${img("/icons/icon-512.png", 256)}
    </div>
    <h2>SIMULATION: launcher masks applied with CSS to the real maskable-512.png (not a device screenshot)</h2>
    <div style="display:flex;gap:24px;align-items:flex-end">
      ${img("/icons/maskable-512.png", 160)}${img("/icons/maskable-512.png", 160, "border-radius:50%")}${img("/icons/maskable-512.png", 160, "border-radius:22%")}${img("/icons/maskable-512.png", 160, "clip-path:inset(10% round 30%)")}
    </div></body></html>`, { waitUntil: "networkidle" });
  await page.screenshot({ path: `${OUT}/14-icons-sheet.png`, fullPage: true });
  index.push({ name: "14-icons-sheet.png", who: "-", path: "(icon files)", final: "-", status: "actual files; masks simulated" });
  await ctx.close();
} finally {
  await browser.close();
}
fs.writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 1));

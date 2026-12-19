// Home role selector, For coaches, and the top bar's account picture (19 Dec): actual renders for Paul's approval,
// plus the checks the brief asks for: the three roles visible without scrolling on a phone and on a desktop, equal
// size, the current one marked; For coaches in the desktop bar; the account picture is the photo, not initials.
import { createRequire } from "node:module";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, OUT = process.env.OUT;
let fails = 0;
const check = (name, ok, got = "") => { if (!ok) fails++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — got ${got}`}`); };
async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "roles-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const sizes = { desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
for (const [size, opts] of Object.entries(sizes)) {
  for (const signedIn of [false, true]) {
    const ctx = await browser.newContext(opts);
    if (signedIn) await ctx.addCookies(await sessionCookies(process.env.PLAYER));
    const page = await ctx.newPage();
    await page.goto(`${WEB}/`, { waitUntil: "networkidle" });
    const cards = page.locator('[data-testid="role-selector"] a');
    const boxes = await cards.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) }; }));
    const vh = opts.viewport.height;
    const tag = `${size} ${signedIn ? "signed in" : "signed out"}`;
    check(`${tag}: three role cards`, boxes.length === 3, boxes.length);
    check(`${tag}: all three visible without scrolling`, boxes.every((b) => b.bottom <= vh), JSON.stringify(boxes));
    check(`${tag}: equal size`, new Set(boxes.map((b) => `${b.w}x${b.h}`)).size === 1, JSON.stringify(boxes));
    check(`${tag}: Player marked current`, (await page.locator('[data-testid="role-player"]').getAttribute("aria-current")) === "page");
    if (size === "desktop") {
      const labels = await page.locator('header nav[aria-label="Main"] a').allTextContents();
      check(`${tag}: For coaches next to For clubs`, labels.join("|").includes("For coaches|For clubs"), labels.join("|"));
      if (signedIn) {
        const src = await page.locator('header [data-testid="account-photo"]').getAttribute("src").catch(() => null);
        check(`${tag}: account picture is the photo`, !!src && src.startsWith(`/api/player-photo/${process.env.PLAYER}?v=`), src);
      }
    }
    await page.screenshot({ path: `${OUT}/home-${size}-${signedIn ? "in" : "out"}.png` });
    await ctx.close();
  }
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await page.goto(`${WEB}/for-coaches`, { waitUntil: "networkidle" });
  check(`${size}: /for-coaches Apply as a coach`, (await page.locator('[data-testid="coach-apply"]').getAttribute("href")) === "/coach/apply");
  await page.screenshot({ path: `${OUT}/for-coaches-${size}.png` });
  await page.goto(`${WEB}/for-clubs`, { waitUntil: "networkidle" });
  await page.screenshot({ path: `${OUT}/for-clubs-${size}.png` });
  await ctx.close();
}
await browser.close();
console.log(fails === 0 ? "HOME ROLES: PASS" : `HOME ROLES: ${fails} FAIL`);
process.exit(fails ? 1 : 0);

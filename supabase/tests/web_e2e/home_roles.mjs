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

// --- WS3 (Paul, 19 Dec): the targeted usability points --------------------------------------------------------------
// Bottom-bar overlap: scrolled to the end of the page, no visible link, button or field in the page's content lies
// under the fixed bottom bar (it can only be reached by scrolling, so at the end it must sit above the bar).
async function underBar(page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const bar = [...document.querySelectorAll("nav")].find((n) => { const st = getComputedStyle(n); const r = n.getBoundingClientRect(); return st.position === "fixed" && r.bottom >= innerHeight - 2 && r.top > innerHeight / 2 && r.height > 0; });
    if (!bar) return { bar: false, hits: [] };
    const top = bar.getBoundingClientRect().top;
    const hits = [...document.querySelectorAll("main a, main button, main input, main select, main textarea, main [role=button]")]
      .filter((e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.height > 0 && r.width > 0 && st.visibility !== "hidden" && r.bottom > top + 1 && r.top < innerHeight; })
      .map((e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 40));
    return { bar: true, hits };
  });
}
const narrow = { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
for (const [size, opts] of [["phone-320", narrow], ["phone-390", sizes.phone]]) {
  for (const who of [null, process.env.PLAYER]) {
    const ctx = await browser.newContext(opts);
    if (who) await ctx.addCookies(await sessionCookies(who));
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto(`${WEB}/`, { waitUntil: "networkidle" });
    const tag = `${size} ${who ? "signed in" : "signed out"}`;
    const fit = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - innerWidth,
      cards: [...document.querySelectorAll('[data-testid="role-selector"] a')].map((a) => {
        const r = a.getBoundingClientRect();
        const clipped = [...a.querySelectorAll("*")].some((c) => c.children.length === 0 && c.textContent.trim() && (c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > r.right + 1 || c.getBoundingClientRect().left < r.left - 1));
        return { w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), clipped };
      }),
      search: (() => { const i = document.querySelector('input[name="q"]'); const r = i?.getBoundingClientRect(); return r ? { w: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null; })(),
    }));
    check(`${tag}: no sideways scrolling`, fit.overflowX <= 0, fit.overflowX);
    check(`${tag}: three role cards, equal, none clipped, all on screen`, fit.cards.length === 3 && new Set(fit.cards.map((c) => `${c.w}x${c.h}`)).size === 1 && fit.cards.every((c) => !c.clipped && c.bottom <= opts.viewport.height), JSON.stringify(fit.cards));
    if (size === "phone-320") check(`${tag}: the area button has its own full row`, await page.evaluate(() => { const b = document.querySelector('button[aria-label^="Area:"]'); const f = document.querySelector('form[role=search]'); return !!b && !!f && b.getBoundingClientRect().top >= f.getBoundingClientRect().bottom - 1 && b.getBoundingClientRect().width >= f.getBoundingClientRect().width - 20; }));
    check(`${tag}: search box usable (≥ 130 px wide, inside the screen, above the fold)`, fit.search && fit.search.w >= 130 && fit.search.left >= 0 && fit.search.right <= opts.viewport.width && fit.search.bottom <= opts.viewport.height, JSON.stringify(fit.search));
    if (who) {
      const tab = page.locator('nav a[href="/me"]').filter({ hasText: "Bookings" }).filter({ visible: true });
      check(`${tag}: Bookings is one tap away in the bottom bar`, (await tab.count()) === 1, await tab.count());
      const next = page.locator('main a[href^="/bookings/"]');
      check(`${tag}: the upcoming booking is on Home`, (await next.count()) >= 1, await next.count());
      await page.screenshot({ path: `${OUT}/ws3-${size}-in-top.png` });
    }
    const ub = await underBar(page);
    check(`${tag}: Home end: nothing actionable under the bottom bar`, ub.bar && ub.hits.length === 0, JSON.stringify(ub));
    await page.screenshot({ path: `${OUT}/ws3-${size}-${who ? "in" : "out"}-end.png` });
    for (const path of who ? ["/me", "/profile", "/for-coaches", "/for-clubs", "/courts"] : ["/for-coaches", "/for-clubs", "/courts"]) {
      await page.goto(`${WEB}${path}`, { waitUntil: "networkidle" });
      const u = await underBar(page);
      check(`${tag}: ${path} end: nothing actionable under the bottom bar`, u.bar && u.hits.length === 0, JSON.stringify(u));
      const ox = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(`${tag}: ${path} no sideways scrolling`, ox <= 0, ox);
    }
    if (who) {
      await page.goto(`${WEB}/me`, { waitUntil: "networkidle" });
      check(`${tag}: /me lists the upcoming booking`, (await page.locator('a[href^="/bookings/"]').count()) >= 1);
      await page.screenshot({ path: `${OUT}/ws3-${size}-me.png` });
    }
    check(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
// Arabic: an Arabic name gives Arabic initials in the top bar; an Arabic club name shows whole on Home and Courts; Arabic
// typed in the search reaches the courts search intact
{
  for (const [size, opts] of [["desktop", sizes.desktop], ["phone-390", sizes.phone]]) {
    const ctx = await browser.newContext(opts);
    await ctx.addCookies(await sessionCookies(process.env.ARABIC_PLAYER));
    const page = await ctx.newPage();
    await page.goto(`${WEB}/`, { waitUntil: "networkidle" });
    const ini = page.locator('[data-testid="account-initials"]');
    if (await ini.count()) {
      const t = (await ini.first().textContent())?.trim() ?? "";
      check(`${size} Arabic: account initials are Arabic letters`, /^[\u0600-\u06FF]{1,2}$/.test(t.replace(/\s/g, "")), t);
    } else check(`${size} Arabic: account initials shown`, size !== "desktop", "none");
    await page.locator('input[name="q"]').fill("البترون");
    await Promise.all([page.waitForURL(/\/courts\?q=/), page.locator('input[name="q"]').press("Enter")]);
    check(`${size} Arabic: the search keeps the Arabic text`, decodeURIComponent(new URL(page.url()).searchParams.get("q") ?? "") === "البترون", page.url());
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/ws3-arabic-${size}-courts.png` });
    await page.goto(`${WEB}/club/batroun`, { waitUntil: "networkidle" });
    check(`${size} Arabic: the club page shows the Arabic name`, (await page.getByText("نادي البترون").count()) >= 1);
    await page.screenshot({ path: `${OUT}/ws3-arabic-${size}-club.png` });
    await ctx.close();
  }
}
await browser.close();
console.log(fails === 0 ? "HOME ROLES: PASS" : `HOME ROLES: ${fails} FAIL`);
process.exit(fails ? 1 : 0);

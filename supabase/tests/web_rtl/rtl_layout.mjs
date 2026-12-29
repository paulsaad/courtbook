// H2 (22 Dec): Arabic right-to-left layout check, local only. Build and start the website with NEXT_PUBLIC_LOCALES=en,ar on
// port 3917 (no database needed for these pages), then: PW_MODULE=/tmp/pwdeps/node_modules node supabase/tests/web_rtl/rtl_layout.mjs
// Checks every page at 320, 390, 768 and 1280 px in Arabic and English: the page direction, no sideways scrolling.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_MODULE + "/");
const { chromium } = require("playwright");
const pages = ["/login", "/for-clubs", "/for-coaches", "/courts", "/play", "/privacy", "/"];
const widths = [320, 390, 768, 1280];
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let bad = 0;
for (const lang of ["ar", "en"]) for (const w of widths) {
  const ctx = await b.newContext({ viewport: { width: w, height: 800 } });
  await ctx.addCookies([{ name: "ms_lang", value: lang, url: "http://127.0.0.1:3917" }]);
  const p = await ctx.newPage();
  for (const path of pages) {
    const r = await p.goto("http://127.0.0.1:3917" + path, { waitUntil: "networkidle", timeout: 30000 }).catch((e) => null);
    const s = await p.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang,
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      nav: [...document.querySelectorAll('nav a')].map((a) => a.textContent.trim()).filter(Boolean).slice(0, 6).join("|") }));
    const okDir = lang === "ar" ? s.dir === "rtl" : s.dir === "ltr";
    const ok = okDir && s.over <= 0;
    if (!ok) bad++;
    console.log(`${ok ? "ok  " : "BAD "} ${lang} ${w}px ${path} status=${r?.status()} dir=${s.dir} overflow=${s.over} nav=${s.nav}`);
    if (lang === "ar" && (w === 390 || w === 1280) && ["/login", "/for-clubs", "/courts"].includes(path)) await p.screenshot({ path: `/tmp/rtlshots/ar-${w}${path.replace(/\//g, "_") || "_home"}.png` });
  }
  await ctx.close();
}
await b.close();
console.log(bad ? `${bad} problems` : "all pages: direction right, no sideways scrolling");
process.exitCode = bad ? 1 : 0;

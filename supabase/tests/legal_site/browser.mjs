// WS9: the legal-only pages in Chrome: layout and basic accessibility at phone, tablet and desktop widths.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const BASE = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const problems = [];
try {
  for (const w of [320, 390, 768, 1280]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, isMobile: w < 768, hasTouch: w < 768 });
    const p = await ctx.newPage();
    for (const path of ["/privacy", "/terms", "/delete-account", "/support"]) {
      const r = await p.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
      const m = await p.evaluate(() => {
        const links = [...document.querySelectorAll("a")];
        const small = [...document.querySelectorAll("main p, main li")].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12).length;
        return {
          over: document.documentElement.scrollWidth - innerWidth, h1: document.querySelectorAll("h1").length, lang: document.documentElement.lang,
          title: document.title, unnamed: links.filter((a) => !(a.textContent ?? "").trim() && !a.getAttribute("aria-label")).length,
          imgNoAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length, small, main: !!document.querySelector("main"),
          tabbar: !!document.querySelector("nav[aria-label='Main'], [data-testid='tab-bar']"),
        };
      });
      const where = `${path} at ${w}px`;
      if (r?.status() !== 200) problems.push(`${where}: status ${r?.status()}`);
      if (m.over > 0) problems.push(`${where}: ${m.over}px sideways scroll`);
      if (m.h1 !== 1) problems.push(`${where}: ${m.h1} h1`);
      if (!m.lang) problems.push(`${where}: no lang`);
      if (!m.title) problems.push(`${where}: no title`);
      if (m.unnamed) problems.push(`${where}: ${m.unnamed} links without a name`);
      if (m.imgNoAlt) problems.push(`${where}: ${m.imgNoAlt} images without alt`);
      if (m.small) problems.push(`${where}: ${m.small} text blocks under 12px`);
      if (!m.main) problems.push(`${where}: no main landmark`);
      if (m.tabbar) problems.push(`${where}: the app's tab bar is shown`);
    }
    await ctx.close();
  }
} finally { await browser.close(); }
console.log(problems.length ? `problems: ${problems.join("; ")}` : "browser: 16 page views, no problems");
process.exit(problems.length ? 1 : 0);

import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("/tmp/pwdeps/node_modules/playwright-core");
const DEV = { iphone11: [414, 896, 2], a17: [412, 915, 2.625], narrow: [768, 1024, 1], desktop: [1440, 900, 1] };
const jobs = JSON.parse(readFileSync(process.argv[2] ?? "/home/claude/aplus/out/jobs.json", "utf8"));
const only = process.argv[3];
mkdirSync("/home/claude/aplus/out/png", { recursive: true });
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--allow-file-access-from-files"] });
for (const j of jobs) {
  if (only && !j.name.includes(only)) continue;
  const [w, h, dpr] = DEV[j.device];
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: Math.min(dpr, 2) });
  const p = await ctx.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(String(e))); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto(`file:///home/claude/aplus/out/html/${j.name}.html`); await p.waitForTimeout(250);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await p.screenshot({ path: `/home/claude/aplus/out/png/${j.name}__${j.device}.png`, fullPage: !!j.full });
  console.log(`${j.name}__${j.device}${over > 0 ? " OVERFLOW " + over : ""}${errs.length ? " ERR " + errs.join("|").slice(0, 200) : ""}`);
  await ctx.close();
}
await b.close();

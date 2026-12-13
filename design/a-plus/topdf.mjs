import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("/tmp/pwdeps/node_modules/playwright-core");
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--allow-file-access-from-files"] });
const p = await b.newPage();
await p.goto("file:///home/claude/aplus/out/proposal.html", { waitUntil: "load" }); await p.waitForTimeout(800);
await p.pdf({ path: "/home/claude/aplus/out/MatchSlot-Direction-A-plus.pdf", width: "1600px", height: "1000px", printBackground: true });
await b.close();

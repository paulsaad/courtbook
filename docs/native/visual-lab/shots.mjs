// Visual lab: renders the app's real screens (web build of the native code) with faked server answers.
import { chromium } from "playwright-core";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import { createHmac } from "node:crypto";
const ROOT = process.env.WEBOUT ?? "/tmp/vis-web", OUT = process.env.OUT ?? "/tmp/vis-shots";
fs.mkdirSync(OUT, { recursive: true });
const server = http.createServer((req, res) => {
  let f = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, "index.html");
  const type = f.endsWith(".js") ? "text/javascript" : f.endsWith(".html") ? "text/html" : f.endsWith(".ttf") ? "font/ttf" : f.endsWith(".png") ? "image/png" : f.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
  res.writeHead(200, { "content-type": type }); fs.createReadStream(f).pipe(res);
}).listen(8098);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const UID = "11111111-1111-4111-8111-111111111111";
const SECRET = fs.readFileSync("/tmp/courtbook-api/env", "utf8").match(/API_JWT_SECRET=(.*)/)[1].trim();
const tok = (sub, email) => { const h = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, email, role: "authenticated", exp: 4102444800, aud: "authenticated", iat: 1765600000 })}`; return `${h}.${createHmac("sha256", SECRET).update(h).digest("base64url")}`; };
const head = "";
const ahead = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "anon", exp: 4102444800, iat: 1765600000 })}`;
const anonJwt = `${ahead}.${createHmac("sha256", SECRET).update(ahead).digest("base64url")}`;
const sessionFor = (empty) => { const sub = empty ? "88888888-8888-4888-8888-888888888888" : UID, email = empty ? "ziad@example.com" : "nour@example.com";
  return { access_token: tok(sub, email), refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800,
    user: { id: sub, email, aud: "authenticated", role: "authenticated", app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" } }; };
const _unused = { access_token: "", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800,
  user: { id: UID, email: "nour@example.com", aud: "authenticated", role: "authenticated", app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" } };
const DEVICES = { iphone: { w: 414, h: 896 }, android: { w: 384, h: 854 } };
const cases = JSON.parse(process.env.CASES ?? "[]");
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--font-render-hinting=none"] });
const unknown = new Set();
for (const c of cases) {
  const d = DEVICES[c.device ?? "iphone"];
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "Asia/Beirut" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`  [${c.name}] pageerror: ${String(e).slice(0, 200)}`));
  await page.route("**/storage/v1/object/public/**", async (route) => {
    const u = route.request().url(); const m = u.match(/club-media\/([a-z]+)\/(cover|logo)/);
    const f = m ? `img/${m[1]}-${m[2]}.${m[2] === "cover" ? "jpg" : "png"}` : null;
    if (f && fs.existsSync(f)) return route.fulfill({ body: fs.readFileSync(f), contentType: f.endsWith("jpg") ? "image/jpeg" : "image/png" });
    unknown.add("storage " + u.slice(0, 140)); return route.fulfill({ status: 404, body: "" });
  });
  await page.route("http://127.0.0.1:54329/rest/**", async (route) => {
    const h = { ...route.request().headers() };
    if (h.apikey === "anon-test-key") h.apikey = anonJwt;
    if (h.authorization === "Bearer anon-test-key") h.authorization = `Bearer ${anonJwt}`;
    return route.continue({ headers: h });
  });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("54329")) unknown.add(`${r.status()} ${r.url().replace("http://127.0.0.1:54329", "").slice(0, 150)}`); });
  await page.addInitScript(([s, signed, variant, extra]) => {
    localStorage.clear();
    if (signed) localStorage.setItem("sb-127-auth-token", JSON.stringify(s));
    if (variant) localStorage.setItem("visual-lab", variant);
    for (const [k, v] of Object.entries(extra ?? {})) localStorage.setItem(k, v);
  }, [sessionFor(!!c.empty), !!c.signedIn, c.variant ?? "", c.storage ?? {}]);
  if (c.zoom) await page.addInitScript((z) => {
    // larger text: every leaf text element scaled (an approximation of the phone's text size; RN-web has no fontScale)
    const scale = () => document.querySelectorAll("div,span").forEach((el) => {
      if (el.dataset.scaled) return;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (el.childElementCount === 0 && el.textContent && fs) { el.style.fontSize = `${fs * z}px`; el.style.lineHeight = "normal"; el.dataset.scaled = "1"; }
    });
    new MutationObserver(scale).observe(document, { subtree: true, childList: true });
  }, c.zoom);
  await page.goto(`http://localhost:8098${c.path}`);
  await page.waitForTimeout(c.wait ?? 2500);
  for (const step of c.steps ?? []) {
    if (step.click) await page.getByText(step.click, { exact: step.exact ?? false }).first().click({ timeout: 4000 }).catch((e) => console.log(`  [${c.name}] click failed: ${step.click}`));
    if (step.testid) await page.getByTestId(step.testid).first().click({ timeout: 4000 }).catch(() => console.log(`  [${c.name}] testid failed: ${step.testid}`));
    if (step.scroll) await page.mouse.wheel(0, step.scroll);
    await page.waitForTimeout(step.wait ?? 900);
  }
  await page.screenshot({ path: `${OUT}/${c.name}.png`, fullPage: false });
  console.log(`shot ${c.name}`);
  await ctx.close();
}
if (unknown.size) console.log("NOTES:\n" + [...unknown].join("\n"));
await browser.close(); server.close();

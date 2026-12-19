// Profile photo flow, before/after (photo UX, 18 Dec). Called by photo_flow.sh; ACTUAL renders of the real build at a
// phone viewport, against the local scratch API. Measures what the browser sends from the tap to the answer.
// MODE=before: the old flow (rules dialog, then picker, then upload). MODE=after: Paul's approved design (18 Dec): two
// lines and "Add/Change photo" (the tap records the agreement and opens the picker) → crop → Use photo.
// A real Save reaches the real route (claim, decode, re-encode) and stops at screening (not configured locally: 503).
// The "published" and "rejected" states are answered by a browser stub (route.fulfill), labelled STUB in the index.
import fs, { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, OUT = process.env.OUT, MODE = process.env.MODE, PHOTO = process.env.PHOTO;
const results = { mode: MODE, shots: [], checks: [] };
const check = (name, ok, got = "") => { results.checks.push({ name, ok: !!ok, got }); console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — got ${got}`}`); };

async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "photo-flow-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.addCookies(await sessionCookies(process.env.PLAYER));
// the bytes the page really sends: the photo file in each FormData POST (CDP may omit large request bodies)
await ctx.addInitScript(() => {
  const f = window.fetch; window.__sent = [];
  window.fetch = (u, o) => { const b = o?.body; if (b instanceof FormData && b.get("file")) window.__sent.push({ url: String(u), bytes: b.get("file").size, type: b.get("file").type }); return f(u, o); };
});
const page = await ctx.newPage();
let log = [];
page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/rest/") || u.origin === new URL(API_URL).origin) log.push({ method: r.method(), path: u.pathname, bytes: r.postDataBuffer()?.length ?? 0 }); });
const shot = async (name, note) => {
  const file = `${MODE}-${name}.png`;
  await page.screenshot({ path: `${OUT}/${file}`, fullPage: false });
  results.shots.push({ file, note });
};
const t0 = () => { log = []; return Date.now(); };

await page.goto(`${WEB}/profile`, { waitUntil: "networkidle" });
await page.getByText("Change photo").waitFor();
await shot("1-profile", MODE === "before" ? "Profile with the current photo" : "First photo: the two lines above the button (rules not yet agreed)");

if (MODE === "before") {
  t0();
  await page.getByText("Change photo").click();
  await page.getByRole("dialog", { name: "Photo rules" }).waitFor();
  const beforePicker = [...log];
  await shot("2-rules", "Tap Change photo: the rules dialog first (a request to the server before it opens)");
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("I agree").click();
  await (await chooser).setFiles(PHOTO);
  const t = Date.now();
  await page.locator("p[role=alert]").waitFor({ timeout: 30000 });
  const ms = Date.now() - t;
  await shot("3-real-save", "Real save: the server answers (screening not configured locally)");
  results.real = { ms, beforePicker, requests: [...log], sent: await page.evaluate(() => window.__sent.slice(-1)), error: await page.locator("p[role=alert]").textContent() };
  check("old flow: the rules dialog opened before the picker", results.shots.some((s) => s.file.endsWith("2-rules.png")));
} else {
  await page.getByRole("button", { name: "Photo rules" }).click();
  await shot("1b-photo-rules", "Photo rules link: the full rules in place");
  await page.getByRole("button", { name: "Photo rules" }).click();
  // the tap records the agreement and opens the picker together (the picker must open inside the tap)
  let t = t0();
  let chooser = page.waitForEvent("filechooser");
  await page.getByText("Change photo").click();
  await (await chooser).setFiles(PHOTO);
  await page.waitForTimeout(300);
  check("the tap's only request is the agreement", log.length === 1 && log[0].path.endsWith("/rpc/accept_photo_rules"), JSON.stringify(log));
  const dialog = page.getByRole("dialog", { name: "Your photo" });
  await dialog.waitFor();
  await page.waitForTimeout(200);
  await shot("2-crop", "Crop: the hint, Use photo, Cancel (no rules text)");
  // accessibility of the crop step (axe-core, WCAG 2.1 A/AA; as a11y_responsive.mjs: critical and serious fail)
  await page.addScriptTag({ content: readFileSync(`${process.env.PW_MODULE}/axe-core/axe.min.js`, "utf8") });
  const axe = await page.evaluate(async () => (await window.axe.run(document.querySelector("[data-testid=photo-crop]"),
    { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, resultTypes: ["violations"] })).violations.map((v) => `${v.impact}:${v.id}`));
  results.axe = axe;
  check("crop step: no critical or serious accessibility violation", !axe.some((v) => /^(critical|serious):/.test(v)), axe.join(","));
  const area = page.locator("canvas[role='img']");
  const box = await area.boundingBox();
  await page.getByRole("slider", { name: "Zoom" }).fill("1.8");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 6 }); await page.mouse.up();
  await shot("3-crop-adjusted", "Crop: zoomed and moved");
  t = t0();
  await page.getByRole("button", { name: "Use photo" }).click();
  await page.locator("p[role=alert]").waitFor({ timeout: 30000 });
  const ms = Date.now() - t;
  results.real = { ms, requests: [...log], sent: await page.evaluate(() => window.__sent.slice(-1)), error: await page.locator("p[role=alert]").textContent() };
  await shot("4-real-save-refused", "Real save: the server answers (screening not configured locally); the current photo is kept");
  check("real refusal keeps the current photo", (await page.locator("img[alt='Your photo']").getAttribute("src"))?.includes("/api/player-photo/"));

  // STUB: the published answer, delayed so the saving state can be seen
  await page.route("**/api/player-photo", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await new Promise((r) => setTimeout(r, 2500));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ version: 999, state: "approved" }) });
  });
  chooser = page.waitForEvent("filechooser");
  await page.getByText("Change photo").click();
  await (await chooser).setFiles(PHOTO);
  await dialog.waitFor();
  await page.getByRole("slider", { name: "Zoom" }).fill("2.2");
  await page.getByRole("button", { name: "Use photo" }).click();
  await page.getByTestId("photo-spinner").waitFor();
  await shot("5-saving", "STUB answer (delayed): saving, the current photo stays under a spinner");
  await page.getByTestId("photo-spinner").waitFor({ state: "detached" });
  await page.waitForTimeout(200);
  await shot("6-saved", "STUB answer: published; the new photo shown from memory, no reload");
  check("published: the new photo is shown", (await page.locator("img[alt='Your photo']").getAttribute("data-version")) === "999");
  await page.unroute("**/api/player-photo");

  // STUB: the screening's rejection
  await page.route("**/api/player-photo", (route) => route.request().method() !== "POST" ? route.continue()
    : route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "We couldn't use this photo. Please choose another one.", code: "photo_rejected" }) }));
  chooser = page.waitForEvent("filechooser");
  await page.getByText("Change photo").click();
  await (await chooser).setFiles(PHOTO);
  await dialog.waitFor();
  await page.getByRole("button", { name: "Use photo" }).click();
  await page.locator("p[role=alert]").waitFor();
  await shot("7-rejected", "STUB answer: rejected by the screening; the photo from before is kept");
  check("rejected: the previous photo is kept", (await page.locator("img[alt='Your photo']").getAttribute("data-version")) === "999");
  check("agreed: the two lines are gone", (await page.getByTestId("photo-first").count()) === 0);
  await page.unroute("**/api/player-photo");
  await page.getByText("Remove photo").click();
  await page.getByTestId("photo-remove-confirm").waitFor();
  await shot("8-remove-confirm", "Remove photo asks once");
  await page.getByRole("button", { name: "Cancel" }).click();
}

fs.writeFileSync(`${OUT}/${MODE}.json`, JSON.stringify(results, null, 2));
await browser.close();
const failed = results.checks.filter((c) => !c.ok).length;
console.log(`photo flow (${MODE}): ${results.shots.length} screenshots, ${results.checks.length - failed}/${results.checks.length} checks`);
console.log(JSON.stringify(results.real));
process.exit(failed ? 1 : 0);

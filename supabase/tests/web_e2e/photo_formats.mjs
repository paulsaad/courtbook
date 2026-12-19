// Photo formats through the website (Paul, 19 Dec: GIF and HEIC chosen in the website may be converted to a still JPEG;
// a GIF uses its first frame). Called by photo_flow.sh with SCRIPT=photo_formats.mjs: the REAL website build in a real
// Chrome, against the local scratch API. Screening is not configured locally, so every real Save ends in the route's 503
// after the real claim, decode and re-encode: what this proves is what the browser SHOWS in the crop, what it SENDS, and
// that a failed save keeps the current photo; the bytes sent are written to OUT/sent-*.jpg for the server-side check
// (src/lib/playerPhoto/sentEquivalence.test.ts with PHOTO_SENT=OUT: published and screened copies of those bytes agree).
// Then a real Remove (DELETE through the real route) and the top bar's account picture.
import fs from "node:fs";
import { createRequire } from "node:module";
import sharp from "sharp";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, OUT = process.env.OUT;
const results = { checks: [], sent: {} };
const check = (name, ok, got = "") => { results.checks.push({ name, ok: !!ok, got }); console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — got ${got}`}`); };
const near = (p, q, tol = 45) => p.length >= 3 && [0, 1, 2].every((i) => Math.abs(p[i] - q[i]) <= tol);

// --- the test images -------------------------------------------------------------------------------------------------
// 600×400 (not square; its centre square is x 100..500): red block top-left and blue block bottom-right INSIDE the centre
// square, green bands outside it; the background tells the frames apart.
const W = 600, H = 400;
async function marked(bg) {
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    let c = bg;
    if (x < 100 || x >= 500) c = [0, 160, 0];
    else if (x < 220 && y < 120) c = [220, 30, 30];
    else if (x >= 380 && y >= 280) c = [30, 30, 220];
    raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2];
  }
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } });
}
const YELLOW = [200, 200, 60], CYAN = [60, 200, 200];
const f1 = await (await marked(YELLOW)).png().toBuffer(), f2 = await (await marked(CYAN)).png().toBuffer();
fs.writeFileSync(`${OUT}/anim.gif`, await sharp([f1, f2], { join: { animated: true } }).gif({ loop: 0, delay: [300, 300] }).toBuffer());
check("fixture: the GIF has two frames", (await sharp(`${OUT}/anim.gif`).metadata()).pages === 2);
// the same picture stored sideways (rotated 90° counter-clockwise) with EXIF orientation 6 ("turn clockwise to show")
const side = await (await marked(YELLOW)).rotate(-90).raw().toBuffer({ resolveWithObject: true });
fs.writeFileSync(`${OUT}/rotated.jpg`, await sharp(side.data, { raw: side.info }).jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer());
check("fixture: the JPEG is stored 400×600 with orientation 6", await sharp(`${OUT}/rotated.jpg`).metadata().then((m) => m.width === 400 && m.height === 600 && m.orientation === 6));
// a HEIC this Chrome cannot decode (Chrome has no HEIC decoder; Safari has): it must be refused on the device, nothing sent
fs.writeFileSync(`${OUT}/photo.heic`, Buffer.concat([Buffer.from("000000186674797068656963", "hex"), Buffer.alloc(200, 7)]));

// --- the browser -----------------------------------------------------------------------------------------------------
async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); jar.push(c); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "photo-formats-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.addCookies(await sessionCookies(process.env.PLAYER));
// the bytes the page really sends (the file part of each photo POST), kept as base64 for the server-side check
await ctx.addInitScript(() => {
  const f = window.fetch; window.__sent = [];
  window.fetch = async (u, o) => {
    const b = o?.body;
    if (b instanceof FormData && b.get("file")) {
      const file = b.get("file"), bytes = new Uint8Array(await file.arrayBuffer());
      let s = ""; for (const x of bytes) s += String.fromCharCode(x);
      window.__sent.push({ url: String(u), type: file.type, size: file.size, b64: btoa(s) });
    }
    return f(u, o);
  };
});
const page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
await page.goto(`${WEB}/profile`, { waitUntil: "networkidle" });
await page.getByText("Change photo").waitFor();
const version = async () => page.locator("img[alt='Your photo']").getAttribute("src");
const before = await version();
check("start: the current photo is shown", before?.includes("/api/player-photo/"), before);
check("start: the top bar shows the photo, not initials", (await page.getByTestId("account-photo").count()) === 1);
check("the picker offers GIF and HEIC", (await page.locator("input[type=file]").getAttribute("accept")) === "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif");

// the crop canvas, read back: what the player SEES (its corners, centre)
const seen = () => page.evaluate(() => {
  const c = document.querySelector("canvas[role='img']"), g = c.getContext("2d"), w = c.width, h = c.height;
  const px = (fx, fy) => [...g.getImageData(Math.floor(w * fx), Math.floor(h * fy), 1, 1).data].slice(0, 3);
  return { w, h, tl: px(0.05, 0.05), br: px(0.95, 0.95), mid: px(0.5, 0.5), edge: px(0.01, 0.5) };
});
const decodeSent = async (b64) => {
  const buf = Buffer.from(b64, "base64"), m = await sharp(buf).metadata();
  const raw = await sharp(buf).resize(100, 100, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const at = (x, y) => [...raw.subarray((y * 100 + x) * 3, (y * 100 + x) * 3 + 3)];
  return { buf, format: m.format, width: m.width, height: m.height, orientation: m.orientation ?? null, exif: !!m.exif, tl: at(5, 5), br: at(94, 94), mid: at(50, 50), edge: at(1, 50) };
};

let first = true;
async function choose(file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByText(first ? "Change photo" : "Change photo").click();
  first = false;
  await (await chooser).setFiles(file);
}
for (const [name, file] of [["gif", `${OUT}/anim.gif`], ["rotated", `${OUT}/rotated.jpg`]]) {
  await choose(file);
  await page.getByTestId("photo-crop").waitFor();
  await page.waitForTimeout(400);   // let an animated <img>, were one used, move on to frame 2 (300 ms)
  const v = await seen();
  check(`${name}: the crop shows the first frame / upright picture (red top-left, blue bottom-right, background yellow)`,
    near(v.tl, [220, 30, 30]) && near(v.br, [30, 30, 220]) && near(v.mid, YELLOW), JSON.stringify(v));
  check(`${name}: the crop shows the centre square, no green band`, !near(v.edge, [0, 160, 0]), JSON.stringify(v.edge));
  const n = await page.evaluate(() => window.__sent.length);
  await page.getByRole("button", { name: "Use photo" }).click();
  await page.locator("p[role=alert]").waitFor({ timeout: 30000 });
  const sent = await page.evaluate((k) => window.__sent[k], n);
  check(`${name}: one file sent`, !!sent, String(n));
  if (sent) {
    const d = await decodeSent(sent.b64);
    fs.writeFileSync(`${OUT}/sent-${name}.jpg`, d.buf);
    results.sent[name] = { type: sent.type, size: sent.size, format: d.format, width: d.width, height: d.height, orientation: d.orientation, exif: d.exif };
    check(`${name}: sent as a JPEG, square, ≤ 640 px, no EXIF`, sent.type === "image/jpeg" && d.format === "jpeg" && d.width === d.height && d.width <= 640 && !d.exif, JSON.stringify(results.sent[name]));
    check(`${name}: what is sent is what the crop showed (first frame, upright, centre square)`,
      near(d.tl, [220, 30, 30]) && near(d.br, [30, 30, 220]) && near(d.mid, YELLOW) && !near(d.edge, [0, 160, 0]), JSON.stringify(d, (k, x) => k === "buf" ? undefined : x));
  }
  const alert = await page.locator("p[role=alert]").textContent();
  check(`${name}: the real route answers (screening not configured locally) and the current photo is kept`, (await version()) === before, `${alert} / ${await version()}`);
}

// HEIC this browser cannot read: said on the device, nothing sent, current photo kept
{
  const n = await page.evaluate(() => window.__sent.length);
  await choose(`${OUT}/photo.heic`);
  await page.locator("p[role=alert]", { hasText: "We can't open that photo. Try another one." }).waitFor({ timeout: 10000 });
  check("heic (unreadable here): 'We can't open that photo', no crop, nothing sent, current photo kept",
    (await page.getByTestId("photo-crop").count()) === 0 && (await page.evaluate(() => window.__sent.length)) === n && (await version()) === before);
}

// a real Remove: DELETE through the real route; the profile and the top bar drop the photo at once (no reload)
await page.getByText("Remove photo").click();
await page.getByTestId("photo-remove-confirm").waitFor();
const del = page.waitForResponse((r) => r.url().endsWith("/api/player-photo") && r.request().method() === "DELETE");
await page.getByTestId("photo-remove-confirm").getByRole("button", { name: "Remove", exact: true }).click();
const dr = await del;
check("remove: the real route answers 200", dr.status() === 200, String(dr.status()));
await page.locator("img[alt='Your photo']").waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
check("remove: the profile shows no photo", (await page.locator("img[alt='Your photo']").count()) === 0);
check("remove: the top bar shows initials at once", (await page.getByTestId("account-initials").count()) === 1 && (await page.getByTestId("account-photo").count()) === 0);
await page.reload({ waitUntil: "networkidle" });
check("remove: still gone after a reload (stored)", (await page.locator("img[alt='Your photo']").count()) === 0 && (await page.getByTestId("account-initials").count()) === 1);
await page.screenshot({ path: `${OUT}/formats-after-remove.png` });
check("no page errors", pageErrors.length === 0, pageErrors.join(" | "));

fs.writeFileSync(`${OUT}/formats.json`, JSON.stringify(results, null, 2));
await browser.close();
const failed = results.checks.filter((c) => !c.ok).length;
console.log(`photo formats: ${results.checks.length - failed}/${results.checks.length} checks`);
process.exit(failed ? 1 : 0);

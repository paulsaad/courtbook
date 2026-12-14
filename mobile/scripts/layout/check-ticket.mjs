// Renders the real booking confirmation screen (signed in with a fake session, faked Supabase
// answers) at phone sizes and text scales, and checks the time range never touches the court mark.
import { chromium } from "playwright-core";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.env.WEBOUT ?? "/tmp/courtbook-webout";
const server = http.createServer((req, res) => {
  let f = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, "index.html");
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".ttf") ? "font/ttf" : "text/html" });
  fs.createReadStream(f).pipe(res);
}).listen(8099);

const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "t@courtbook.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const session = { access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user };
const tomorrow = new Date(Date.now() + 26 * 3600e3).toISOString().slice(0, 10);
const booking = (start, end) => ({
  id: "b1", status: "confirmed", start_at: `${tomorrow}T${start}:00+00:00`, end_at: `${tomorrow}T${end}:00+00:00`, price_usd: 45, fee_usd: 0, cancelled_at: null,
  clubs: { name: "Batroun Padel & Tennis Club", slug: "batroun", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: "https://maps.google.com/?q=Batroun", payment_mode: "at_desk" },
  courts: { name: "Tennis 1", sport: "tennis" },
});

const cases = [
  { name: "iPhone SE", w: 375, h: 667, scale: 1 },
  { name: "iPhone 15", w: 393, h: 852, scale: 1 },
  { name: "iPhone 15 Pro Max", w: 430, h: 932, scale: 1 },
  { name: "iPhone SE, text ×1.3", w: 375, h: 667, scale: 1.3 },
  { name: "iPhone SE, text ×1.6 (app maximum)", w: 375, h: 667, scale: 1.6 },
  { name: "iPhone 15, text ×1.6", w: 393, h: 852, scale: 1.6 },
];
const times = [["19:30", "21:00"], ["08:00", "11:00"]]; // UTC → 21:30–23:00 and 10:00–13:00 in Beirut
const SHOWN = { "19:30": "21:30–23:00", "08:00": "10:00–13:00" };   // what the ticket must show, whole

const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failures = 0;
for (const c of cases) for (const [s, e] of times) {
  const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: 2 });
  await ctx.addInitScript((sess) => localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify(sess)), session);
  if (c.scale !== 1) {
    // Larger text: scale every text run's font size, as the phone's text-size setting does (capped in-app at ×1.6).
    await ctx.addInitScript((z) => {
      const scale = () => document.querySelectorAll("div").forEach((el) => {
        if (el.dataset.scaled || el.childElementCount !== 0 || !el.textContent) return;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs) { el.style.fontSize = `${fs * z}px`; el.style.lineHeight = "normal"; el.dataset.scaled = "1"; }
      });
      new MutationObserver(scale).observe(document, { subtree: true, childList: true });
    }, c.scale);
  }
  const page = await ctx.newPage();
  await page.route("https://fakeproj.supabase.co/**", (route) => {
    const url = route.request().url();
    if (url.includes("/rest/v1/bookings")) {
      const b = booking(s, e);
      return route.fulfill({ json: (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object") ? b : [b] });
    }
    // 0.8.0 (M1, CONTRACT-080 §1): the booking screen reads the player's own booking through my_booking (a flat row
    // with its owner); no payment record = paid at the club
    if (url.includes("/rest/v1/rpc/my_booking_payment")) return route.fulfill({ json: [] });
    if (url.includes("/rest/v1/rpc/my_booking")) {
      const b = booking(s, e);
      return route.fulfill({ json: [{ id: b.id, player_id: user.id, club_id: "c1", status: b.status, start_at: b.start_at, end_at: b.end_at,
        hold_expires_at: null, price_usd: b.price_usd, fee_usd: b.fee_usd, club_name: b.clubs.name, club_slug: b.clubs.slug,
        club_timezone: b.clubs.timezone, club_cancel_cutoff_hours: b.clubs.cancel_cutoff_hours, club_location_url: b.clubs.location_url,
        club_payment_mode: b.clubs.payment_mode, club_lat: null, club_lng: null, court_name: b.courts.name, court_sport: b.courts.sport }] });
    }
    if (url.includes("/auth/v1/user")) return route.fulfill({ json: user });
    return route.fulfill({ json: [] });
  });
  await page.goto("http://localhost:8099/booking/b1?new=1");
  // Direction A+ ticket (13 Dec): the time range is one text beside the emerald stub, with the club logo at its right.
  // It must be whole (both times, never cut), clear of the stub and of the logo, inside the screen, and above the
  // hairline where the booking's rows start.
  await page.getByTestId("ticket-time").waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  const time = await page.getByTestId("ticket-time").boundingBox();
  const stub = await page.getByTestId("ticket-stub").boundingBox();
  const logo = await page.getByTestId("ticket-logo").boundingBox();
  const card = await page.getByTestId("ticket").boundingBox();
  const timeText = (await page.getByTestId("ticket-time").innerText()).replace(/\s+/g, "");
  const clipped = await page.getByTestId("ticket-time").evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
  const ok = timeText === SHOWN[s] && !clipped && !overlap(time, stub) && !overlap(time, logo) && time.x >= stub.x + stub.width
    && time.x + time.width <= Math.min(c.w, card.x + card.width) && time.x + time.width <= logo.x - 4;
  const wrapped = time.height > 40;
  const file = `${process.env.SHOTS ?? "/tmp"}/ticket-${c.w}-${c.scale}-${s.replace(":", "")}.png`;
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: c.w, height: Math.min(c.h, card.y + card.height + 40) } });
  console.log(`${c.name}, ${timeText}${clipped ? " [clipped]" : ""}${timeText === SHOWN[s] ? "" : " [text differs]"}: ${ok ? "OK" : "OVERLAP OR CUT"}${wrapped ? " (wraps at the dash)" : " (one line)"}; time right ${Math.round(time.x + time.width)} vs logo ${Math.round(logo.x)}, left ${Math.round(time.x)} vs stub right ${Math.round(stub.x + stub.width)}`);
  if (!ok) failures++;
  await ctx.close();
}
await browser.close();
server.close();
process.exit(failures ? 1 : 0);

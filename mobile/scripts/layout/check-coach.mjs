// 18 Dec (WS9–WS13): screenshots of the coaching screens at phone sizes, in the browser build with faked answers in the
// shapes of the coaching contract (lib/coach/api.ts). For review only: a screen that does not come up is reported and
// photographed as it is, and never fails the layout job (the screens' behaviour is proven by coachScreens.test.tsx).
import { chromium } from "playwright-core";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.env.WEBOUT ?? "/tmp/courtbook-webout";
const SHOTS = process.env.SHOTS ?? "/tmp";
const server = http.createServer((req, res) => {
  let f = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, "index.html");
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".ttf") ? "font/ttf" : "text/html" });
  fs.createReadStream(f).pipe(res);
}).listen(8101);

const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "coach@courtbook.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const session = { access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user };
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);   // Beirut's date (UTC+2)
const at = (h, m = 0) => `${today}T${String(h - 2).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+00:00`;
const fields = { display_name: "Rami Haddad", bio: "Padel coach for beginners and juniors, 8 years.", sports: ["padel", "tennis"], levels: ["beginner", "intermediate"],
  town_id: "t-1", areas: "Tripoli, Koura", qualifications: [{ title: "Level 2 coach", issuer: "Lebanese Padel Federation", year: 2022 }],
  offerings: [{ kind: "individual", sport: "padel", minutes: 60, price_cents: 3000, capacity: null }, { kind: "group", sport: "padel", minutes: 90, price_cents: 1500, capacity: 4 }],
  phone: "+961 70 123 456", contact_via: "whatsapp", declaration: true };
const part = (id, name, price, paid, attended = null) => ({ client_id: id, name, price_cents: price, paid_cents: paid, method: paid ? "cash" : null, attended });
const lessons = [
  { id: "l-1", rev: 1, kind: "individual", sport: "padel", start: at(9), minutes: 60, capacity: null, place_club_id: null, place_text: "Tripoli Sports Club, court 2", note: null, status: "scheduled", participants: [part("c-1", "Maya Khoury", 3000, 3000, true)] },
  { id: "l-2", rev: 1, kind: "group", sport: "padel", start: at(17), minutes: 90, capacity: 4, place_club_id: null, place_text: "Batroun Padel", note: "Bring balls", status: "scheduled",
    participants: [part("c-2", "Karim Saad", 1500, 0), part("c-3", "Lea Nassar", 1500, 1500), part("c-4", "Omar Fares", 1500, 0)] },
  { id: "l-3", rev: 1, kind: "individual", sport: "tennis", start: at(19, 30), minutes: 60, capacity: null, place_club_id: null, place_text: null, note: null, status: "scheduled", participants: [part("c-5", "Nour Haddad", 3500, 0)] },
];
const clients = [
  { id: "c-1", name: "Maya Khoury", phone: "+961 3 111 222", linked: true, notes: null, upcoming: 2, unpaid_cents: 0, last_lesson: at(9) },
  { id: "c-2", name: "Karim Saad", phone: null, linked: false, notes: "Left-handed", upcoming: 1, unpaid_cents: 4500, last_lesson: at(17) },
  { id: "c-5", name: "Nour Haddad", phone: "+961 71 333 444", linked: true, notes: null, upcoming: 1, unpaid_cents: 3500, last_lesson: null },
];
const days = [...Array(7)].map((_, i) => new Date(Date.parse(`${today}T00:00:00Z`) - (6 - i) * 864e5).toISOString().slice(0, 10));
const ANSWERS = {
  my_coach: [{ coach_id: "co-1", status: "approved", listed: true }],
  my_coach_application: [{ id: "a-1", revision: 3, status: "approved", reason: null, updated_at: "2026-12-10T10:00:00Z", fields }],
  coach_lessons: lessons, coach_lesson: [lessons[1]], coach_clients: clients,
  coach_client: [{ ...clients[1], history: [{ ...lessons[1], mine: lessons[1].participants[0] }] }],
  coach_revenue: [{ earned_cents: 64500, paid_cents: 48000, unpaid_cents: 16500, lessons: 21, by_day: days.map((d, i) => ({ day: d, earned_cents: [6000, 9000, 0, 12000, 7500, 15000, 15000][i], paid_cents: [6000, 9000, 0, 9000, 7500, 12000, 4500][i] })) }],
  coach_hours: [{ weekday: 0, start: "16:00", end: "21:00" }, { weekday: 2, start: "16:00", end: "21:00" }, { weekday: 5, start: "09:00", end: "13:00" }],
  my_lessons: [{ id: "l-2", start: at(17), minutes: 90, kind: "group", sport: "padel", coach_name: "Rami Haddad", coach_id: "co-1", place: "Batroun Padel", status: "scheduled", price_cents: 1500, paid_cents: 0 }],
  unread_notice_counts: [{ notices: 0, messages: 0 }],
};
const SCREENS = [
  ["welcome", "/", null],   // signed out: the three roles
  ["register-coach", "/register-coach", "Rami"],
  ["coach-today", "/coach-ws/today", "Karim"],
  ["coach-calendar", "/coach-ws/calendar", "Padel"],
  ["coach-clients", "/coach-ws/clients", "Nour"],
  ["coach-money", "/coach-ws/money", "$"],
  ["coach-profile", "/coach-ws/profile", "Rami"],
  ["coach-lesson", "/coach-lesson/l-2", "Karim"],
  ["coach-lesson-new", "/coach-lesson/edit", "New lesson"],
  ["coach-client", "/coach-client/c-2", "Karim"],
  ["my-lessons", "/my-lessons", "Rami"],
];

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const report = [];
for (const [w, h] of [[393, 852]]) {
  for (const [name, url, expect] of SCREENS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    if (name !== "welcome") await ctx.addInitScript((sess) => { localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify(sess)); }, session);
    const page = await ctx.newPage();
    await page.route("https://fakeproj.supabase.co/**", (route) => {
      const u = route.request().url();
      if (u.includes("/auth/v1/user")) return route.fulfill({ json: user });
      const rpc = /\/rpc\/([a-z_]+)/.exec(u)?.[1];
      if (rpc && ANSWERS[rpc]) return route.fulfill({ json: ANSWERS[rpc] });
      if (u.includes("/rest/v1/towns")) return route.fulfill({ json: [{ id: "t-1", name_en: "Tripoli", name_ar: "طرابلس" }, { id: "t-2", name_en: "Tourza", name_ar: "طورزا" }] });
      if (u.includes("/rest/v1/profiles")) return route.fulfill({ json: { id: user.id, display_name: "Rami Haddad", age_confirmed_at: "2026-01-01T00:00:00Z", rules_accepted_at: "2026-01-01T00:00:00Z" } });
      return route.fulfill({ json: [] });
    });
    let ok = true;
    try {
      await page.goto(`http://localhost:8101${url}`);
      if (expect) await page.getByText(expect).first().waitFor({ timeout: 20000 });
      else await page.waitForTimeout(4000);
    } catch { ok = false; }
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/coach-${name}-${w}.png` });
    report.push(`${ok ? "OK  " : "MISS"} ${name} (${url})`);
    await ctx.close();
  }
}
console.log(["Coaching screens (screenshots for review; never fails the job):", ...report].join("\n"));
await browser.close();
server.close();

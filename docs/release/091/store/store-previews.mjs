// 18 Dec (store, 0.9.1): store PREVIEWS of coaching and profile photos — NOT FOR UPLOAD. Faked answers and illustrated
// avatars; the store set must be genuine phone captures (STORE-091.md §3). Copied from mobile/scripts/layout/check-coach.mjs:
// screenshots of the coaching screens at phone sizes, in the browser build with faked answers in the
// shapes of the coaching contract (lib/coach/contract.ts). For review only: a screen that does not come up is reported and
// photographed as it is, and never fails the layout job (the screens' behaviour is proven by coachScreens.test.tsx).
import { chromium } from "playwright-core";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.env.WEBOUT ?? "/tmp/courtbook-webout";
const SHOTS = process.env.SHOTS ?? "/tmp";
const AVATARS = JSON.parse(fs.readFileSync(process.env.AVATARS ?? "/tmp/avatars.json", "utf8"));
const VERSION = { "u-coach": 3, "u-rami": 3, "u-lea": 2, "u-me": 5, "u-karim": 1 };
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
const range = (h, m, minutes) => { const a = new Date(at(h, m)); return `["${a.toISOString()}","${new Date(a.getTime() + minutes * 60000).toISOString()}")`; };
const part = (id, client, name, price, paid, attended = null) => ({ id, client_id: client, status: "in", price_usd: price, paid_usd: paid, paid_method: paid ? "cash" : null, attended, coach_clients: { name } });
const lessons = [
  { id: "l-1", rev: 1, kind: "individual", sport: "padel", during: range(9, 0, 60), capacity: 1, place_club_id: null, place_text: "Tripoli Sports Club, court 2", status: "scheduled", note: null, clubs: null,
    lesson_participants: [part("p-1", "c-1", "Maya Khoury", "30.00", "30.00", true)] },
  { id: "l-2", rev: 1, kind: "group", sport: "padel", during: range(17, 0, 90), capacity: 4, place_club_id: null, place_text: "Batroun Padel", status: "scheduled", note: "Bring balls", clubs: null,
    lesson_participants: [part("p-2", "c-2", "Karim Saad", "15.00", "0"), part("p-3", "c-3", "Lea Nassar", "15.00", "15.00"), part("p-4", "c-4", "Omar Fares", "15.00", "0")] },
  { id: "l-3", rev: 1, kind: "individual", sport: "tennis", during: range(19, 30, 60), capacity: 1, place_club_id: null, place_text: null, status: "scheduled", note: null, clubs: null,
    lesson_participants: [part("p-5", "c-5", "Nour Haddad", "35.00", "0")] },
];
const lp = (l, i) => ({ status: "in", price_usd: l.lesson_participants[i].price_usd, paid_usd: l.lesson_participants[i].paid_usd, lessons: { during: l.during, status: "scheduled" } });
const clients = [
  { id: "c-1", name: "Maya Khoury", phone: "+961 3 111 222", notes: null, profile_id: "u-maya", lesson_participants: [lp(lessons[0], 0)] },
  { id: "c-2", name: "Karim Saad", phone: null, notes: "Left-handed", profile_id: null, lesson_participants: [lp(lessons[1], 0)] },
  { id: "c-5", name: "Nour Haddad", phone: "+961 71 333 444", notes: null, profile_id: "u-nour", lesson_participants: [lp(lessons[2], 0)] },
];
const coach = { id: "co-1", sports: ["padel", "tennis"], levels: ["beginner", "intermediate"], town_id: "t-1", bio: "Padel coach for beginners and juniors, 8 years.",
  whatsapp: "+96170123456", price_usd: 30, independent_at: "2026-12-10T10:00:00Z", active: true, blocked: false };
const ANSWERS = {
  my_coach_application: { application: { id: "a-1", revision: 2, status: "approved", reason: null, updated_at: "2026-12-10T10:00:00Z",
    data: { sports: coach.sports, levels: coach.levels, town_id: "t-1", bio: coach.bio, whatsapp: coach.whatsapp, price_usd: 30 } }, coach },
  coaches_directory: [{ coach_id: "co-1", name: "Rami Haddad", sports: ["padel", "tennis"], levels: ["beginner", "intermediate"], price_usd: 30, whatsapp: "+96170123456", club_id: null, club_name: null, club_slug: null, town: "Tripoli" },
    { coach_id: "co-2", name: "Lea Nassar", sports: ["padel"], levels: ["advanced"], price_usd: 45, whatsapp: null, club_id: "k-1", club_name: "Batroun Padel", club_slug: "batroun", town: "Batroun" }],
  coach_search: [
    { coach_id: "co-1", name: "Rami Haddad", sports: ["padel", "tennis"], levels: ["beginner", "intermediate"], price_usd: 30, from_usd: 15, group_lessons: true, town: "Tripoli", district: "Tripoli",
      governorate: "North", independent: true, clubs: [], whatsapp: "+96170123456", qualifications: 1, profile_id: "u-rami", photo_version: 3 },
    { coach_id: "co-2", name: "Lea Nassar", sports: ["padel"], levels: ["advanced"], price_usd: 45, from_usd: null, group_lessons: false, town: "Batroun", district: "Batroun",
      governorate: "North", independent: false, clubs: [{ id: "k-1", name: "Batroun Padel", slug: "batroun" }], whatsapp: null, qualifications: 0, profile_id: "u-lea", photo_version: 2 }],
  lesson_chat_messages: [
    { id: "m1", seq: 1, author_id: "u-coach", author_name: "Rami Haddad", mine: false, from_coach: true, body: "Court 2 tonight. Bring water, it'll be warm.", created_at: at(12, 5) },
    { id: "m2", seq: 2, author_id: "u-karim", author_name: "Karim Saad", mine: false, from_coach: false, body: "I'll be 5 minutes late.", created_at: at(12, 40) },
    { id: "m3", seq: 3, author_id: "u-me", author_name: "Lea", mine: true, from_coach: false, body: "See you there!", created_at: at(13, 2) }],
  my_lesson_chats: [{ lesson_id: "l-2", starts_at: at(17), sport: "padel", coach_name: "Rami Haddad", am_coach: false, last_at: at(13, 2), last_body: "See you there!", unread: 2, open: true }],
  lesson_photo_versions: [{ profile_id: "u-coach", version: 3 }, { profile_id: "u-karim", version: 1 }],
  my_photo: [{ state: "approved", approved_version: 5, pending_version: null, declined_version: null }],
  my_photo_version: 5,
  photo_rules_accepted: true,
  coach_card: [{ coach_id: "co-1", name: "Rami Haddad", sports: ["padel", "tennis"], levels: ["beginner", "intermediate"], price_usd: 30, bio: "Padel coach for beginners and juniors, 8 years.", whatsapp: "+96170123456", clubs: [] }],
  coach_revenue: [{ lessons: 21, participants: 34, earned_usd: 645, paid_usd: 480, unpaid_usd: 165, unpaid_count: 6 }],
  my_lessons: [{ lesson_id: "l-2", starts_at: at(17), ends_at: new Date(new Date(at(17)).getTime() + 90 * 60000).toISOString(), kind: "group", sport: "padel", status: "scheduled",
    coach_id: "co-1", coach_name: "Rami Haddad", place_club: null, place_text: "Batroun Padel", price_usd: 15, paid_usd: 0 }],
  unread_notice_counts: [{ notices: 0, messages: 0 }],
};
const TABLES = {
  lessons: lessons, coach_clients: clients, coach_clubs: [],
  coach_offerings: [{ id: "o-1", kind: "individual", sport: "padel", minutes: 60, price_usd: "30.00", capacity: 1 }, { id: "o-2", kind: "group", sport: "padel", minutes: 90, price_usd: "15.00", capacity: 4 }],
  coach_qualifications: [{ id: "q-1", title: "Level 2 coach", issuer: "Lebanese Padel Federation", year: 2022 }],
  availability_rules: [{ weekday: 0, start_time: "16:00:00", end_time: "21:00:00" }, { weekday: 2, start_time: "16:00:00", end_time: "21:00:00" }, { weekday: 5, start_time: "09:00:00", end_time: "13:00:00" }],
  towns: [{ id: "t-1", name_en: "Tripoli", name_ar: "طرابلس" }, { id: "t-2", name_en: "Tourza", name_ar: "طورزا" }],
};
const SCREENS = [
  ["01-coaches", "/coaches", "From $15"],
  ["02-coach-profile", "/coaches/co-1", "Usual hours"],
  ["03-my-lessons", "/my-lessons", "Rami"],
  ["04-lesson-chat", "/lesson-chat/l-2", "Bring water"],
  ["05-coach-today", "/coach-ws/today", "Batroun Padel"],
  ["06-coach-money", "/coach-ws/money", "$"],
  ["07-profile-photo", "/profile", null],
];
const SIZES = { play: [360, 720], iphone: [402, 874] };   // ×3 → 1080×2160 (Play 2:1) and 1206×2622 (App Store 6.3")

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const report = [];
for (const [set, [w, h]] of Object.entries(SIZES)) {
  fs.mkdirSync(`${SHOTS}/${set}`, { recursive: true });
  for (const [name, url, expect] of SCREENS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 3 });
    await ctx.addInitScript((sess) => { localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify(sess)); }, session);
    const page = await ctx.newPage();
    await page.route("https://fakeproj.supabase.co/**", (route) => {
      const u = route.request().url();
      if (u.includes("/auth/v1/user")) return route.fulfill({ json: user });
      const rpc = /\/rpc\/([a-z_]+)/.exec(u)?.[1];
      if (rpc === "player_photo") {
        let who = "u-me"; try { who = JSON.parse(route.request().postData() ?? "{}").p_subject ?? who; } catch {}
        if (who === user.id) who = "u-me";
        if (who === "u-coach") who = "u-rami";
        return route.fulfill({ json: AVATARS[who] ? [{ image: AVATARS[who], version: VERSION[who] ?? 1 }] : [] });
      }
      if (rpc && ANSWERS[rpc] !== undefined) return route.fulfill({ json: ANSWERS[rpc] });
      const table = /\/rest\/v1\/([a-z_]+)/.exec(u)?.[1];
      if (table && TABLES[table]) {
        const q = new URL(u).searchParams;
        let rows = TABLES[table];
        const id = q.get("id"); if (id?.startsWith("eq.")) rows = rows.filter((r) => r.id === id.slice(3));
        const cl = q.get("lesson_participants.client_id");
        if (cl?.startsWith("eq.")) rows = rows.filter((l) => l.lesson_participants.some((x) => x.client_id === cl.slice(3)))
          .map((l) => ({ ...l, lesson_participants: l.lesson_participants.filter((x) => x.client_id === cl.slice(3)) }));
        return route.fulfill({ json: rows });
      }
      if (u.includes("/rest/v1/profiles")) return route.fulfill({ json: { id: user.id, name: "Lea Nassar", phone: null, sports: ["padel"], age_confirmed_at: "2026-01-01T00:00:00Z", rules_accepted_at: "2026-01-01T00:00:00Z" } });
      return route.fulfill({ json: [] });
    });
    let ok = true;
    try {
      await page.goto(`http://localhost:8101${url}`);
      if (expect) await page.getByText(expect).first().waitFor({ timeout: 20000 });
      else await page.waitForTimeout(5000);
    } catch { ok = false; }
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOTS}/${set}/PREVIEW-${name}.png` });
    report.push(`${ok ? "OK  " : "MISS"} ${set} ${name}`);
    await ctx.close();
  }
}
console.log(report.join("\n"));
await browser.close();
server.close();

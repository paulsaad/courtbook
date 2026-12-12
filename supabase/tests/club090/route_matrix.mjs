// WS4 (13 Dec): every website route, as every kind of person, over HTTP against the real build (route_matrix.sh: next
// build + next start on a copy of club090 behind the local API). LOCAL ONLY. Roles: nobody signed in, a player, a
// receptionist, a manager and the owner of Cedars, another club's receptionist, a platform admin. For each (route, role)
// the answer is recorded (status, where a redirect goes, the size) and these invariants are checked:
//   I1 no route answers 5xx to anybody
//   I2 nobody signed in never gets a page that needs a sign-in (it is sent to /login, or the page does not exist)
//   I3 a person who is not a member of Cedars never gets a Cedars workspace page (404 or /login), and a Cedars member
//      never gets another club's workspace (404)
//   I4 an admin page shows admin content to a platform admin only ("Admins only." or a refusal for everybody else)
//   I5 a Cedars-only customer phone (from its bookings) appears in no page except Cedars' own workspace, for its
//      members
// What each rank may READ inside a page is the database's (db_enforcement.sh, access_matrix.sh, portal.sh); here, the
// pages' doors.
// The full matrix is written to MATRIX (JSON) for the record.
import fs from "node:fs";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const WEB = process.env.WEB_URL, DB = process.env.API_DB, OUT = process.env.MATRIX ?? "/tmp/route-matrix.json";
const U = { owner: "c9000000-0000-4000-8000-00000000a001", manager: "c9000000-0000-4000-8000-00000000a002", reception: "c9000000-0000-4000-8000-00000000a003",
  other: "c9000000-0000-4000-8000-00000000a004", admin: "c9000000-0000-4000-8000-00000000a005", player: "c9000000-0000-4000-8000-00000000a006" };
const ROLES = ["anon", "player", "reception", "manager", "owner", "other", "admin"];
const sql = (q) => execFileSync("sudo", ["-u", "postgres", "psql", "-X", "-At", "-d", DB, "-c", q]).toString().trim();
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

async function cookieHeader(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub.slice(-4)}@club090.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "route-matrix-no-refresh" });
  if (error) throw new Error(error.message);
  return jar.map((c) => `${c.name}=${c.value}`).join("; ");
}

// concrete values for the dynamic segments, from the database
const cedars = sql(`select slug from clubs c join club_staff s on s.club_id = c.id where s.profile_id = '${U.owner}' and s.role = 'owner' limit 1`);
const otherSlug = sql(`select c.slug from clubs c join club_staff s on s.club_id = c.id where s.profile_id = '${U.other}' limit 1`);
// a customer phone that appears in Cedars' bookings only (the synthetic data shares guest names between clubs), from a
// booking of today or later so the workspace lists it; matched with spaces, dashes and dots removed from the page
const phone = sql(`select b.guest_phone from bookings b join clubs c on c.id = b.club_id where c.slug = '${cedars}' and b.guest_phone is not null
  and not exists (select 1 from bookings o where o.club_id <> b.club_id and o.guest_phone = b.guest_phone) and b.status = 'confirmed'
  and b.start_at >= date_trunc('day', now() at time zone 'Asia/Beirut') at time zone 'Asia/Beirut' order by b.start_at limit 1`);
if (!phone) { console.log("SETUP: no Cedars-only customer phone in the data"); process.exit(2); }
const phoneDigits = phone.replace(/\D/g, "");
const hasPrivate = (body) => !!body && body.replace(/[\s.\-()\u00a0]/g, "").includes(phoneDigits.slice(-8));
// who is a member of which club, from the database (a person can hold different roles in two clubs)
const memberOf = (slug) => ROLES.filter((r) => r !== "anon" && sql(`select count(*) from club_staff s join clubs c on c.id = s.club_id where c.slug = '${slug}' and s.profile_id = '${U[r]}'`) !== "0");
const bookingOfPlayer = sql(`select id from bookings where player_id = '${U.player}' order by start_at desc limit 1`) || crypto.randomUUID();
const matchId = sql(`select id from matches order by created_at desc limit 1`) || crypto.randomUUID();
const coachId = sql(`select id from coaches limit 1`) || crypto.randomUUID();
console.log(`Cedars = ${cedars}; another club = ${otherSlug}; private marker = a Cedars-only customer phone (last 8 digits)`);

const staffPages = ["", "/overview", "/bookings", "/customers", "/hours", "/money", "/reports", "/setup", "/team", "/payments", "/settings"];
const PAGES = [
  ...["/", "/privacy", "/terms", "/support", "/delete-account", "/levels", "/courts", "/age", "/login", "/account-closed", "/club-invite", "/pay/app-return"].map((p) => ({ p, kind: "public" })),
  ...[`/club/${cedars}`, `/club/${cedars}/info`, `/club/${cedars}/matches`, `/club/${cedars}/coaches`].map((p) => ({ p, kind: "public" })),
  ...["/me", "/messages", "/notifications", "/play", "/coach", "/coaches", "/profile", "/profile/blocked", "/details", "/bookings", `/bookings/${bookingOfPlayer}`, `/matches/${matchId}`, `/coaches/${coachId}`, `/pay/${bookingOfPlayer}`, "/staff"].map((p) => ({ p, kind: "signed_in" })),
  ...staffPages.map((s) => ({ p: `/staff/${cedars}${s}`, kind: "cedars" })),
  ...staffPages.map((s) => ({ p: `/staff/${otherSlug}${s}`, kind: "other_club" })),
  ...["/admin", "/admin/clubs", `/admin/clubs/${cedars}`, "/admin/deletions", "/admin/notices", "/admin/payments", "/admin/photos", "/admin/reports", "/admin/sports", "/admin/monitoring"].map((p) => ({ p, kind: "admin" })),
];
const cookies = { anon: "" };
for (const r of ROLES.filter((x) => x !== "anon")) cookies[r] = await cookieHeader(U[r]);

// A page that has started streaming cannot change its HTTP status: Next.js then sends 200 and performs a redirect or a
// "not found" inside the page (a refresh meta element, an RSC NEXT_REDIRECT / NEXT_HTTP_ERROR_FALLBACK;404 marker). Both
// forms are read here, so a 200 that is really a redirect to /login or a "not found" is counted as such.
async function get(path, role) {
  const res = await fetch(WEB + path, { redirect: "manual", headers: cookies[role] ? { cookie: cookies[role] } : {} });
  const body = res.status === 200 || res.status === 404 ? await res.text() : "";
  let to = res.headers.get("location") ?? "";
  const meta = body.match(/<meta[^>]*__next-page-redirect[^>]*content="\d+;url=([^"]+)"/) || body.match(/NEXT_REDIRECT;(?:push|replace);([^;"\\]+);/);
  if (!to && meta) to = meta[1].replace(/&amp;/g, "&");
  const notFound = res.status === 404 || /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/.test(body);
  return { status: res.status, location: to, body: notFound || to ? "" : body, rawPrivate: body, notFound };
}
const matrix = [];
for (const { p, kind } of PAGES) {
  for (const role of ROLES) {
    const r = await get(p, role);
    const loc = r.location.replace(WEB, "");
    const text = r.body.replace(/<script[\s\S]*?<\/script>/g, "");
    const priv = hasPrivate(r.rawPrivate);
    const refused = text.includes("You are not staff at");   // the 0.8.0 desk pages' refusal (no data)
    const shown = r.status === 200 && !r.notFound && !r.location && !refused;   // the page itself, as asked
    matrix.push({ path: p, kind, role, status: r.status, to: loc.split("?")[0], shown, notFound: r.notFound, private: priv, adminsOnly: text.includes("Admins only."), bytes: r.body.length });
  }
}
fs.writeFileSync(OUT, JSON.stringify(matrix, null, 1));
const m = (f) => matrix.filter(f);
const where = (rows) => rows.slice(0, 6).map((x) => `${x.role} ${x.path} → ${x.status}${x.to ? " " + x.to : ""}`).join("; ");
const members = { cedars: memberOf(cedars), other_club: memberOf(otherSlug) };
console.log(`members: ${cedars} = ${members.cedars.join(", ")}; ${otherSlug} = ${members.other_club.join(", ")}`);
let bad;
bad = m((x) => x.status >= 500); ok(`I1 no 5xx for any of ${matrix.length} (route, role) pairs`, !bad.length, where(bad));
bad = m((x) => x.role === "anon" && ["signed_in", "cedars", "other_club", "admin"].includes(x.kind) && x.shown && !x.adminsOnly);
ok("I2 nobody signed in never gets a page that needs a sign-in (sent to /login, or not found)", !bad.length, where(bad));
const anonTo = (p) => (matrix.find((y) => y.role === "anon" && y.path === p) ?? {}).to ?? "";
bad = m((x) => x.role === "anon" && ["signed_in", "cedars", "other_club"].includes(x.kind) && x.to && !x.to.startsWith("/login") && x.to !== "/" && !anonTo(x.to).startsWith("/login"));
ok("I2b ...and every redirect for nobody goes to /login (directly, or through a page that sends them there)", !bad.length, where(bad));
// D-A1 (SPEC-AND-ACCEPTANCE-DECISIONS-090.md): a platform admin has read-only access to club operational records. On the
// website that is the 0.8.0 desk pages (calendar, payments, settings), each read recorded in admin_support_access (0125);
// the 0.9.0 workspace pages (portalContext) are for the club's members only.
const deskPage = (p) => /^\/staff\/[^/]+(\/payments|\/settings)?$/.test(p);
bad = m((x) => ["cedars", "other_club"].includes(x.kind) && x.role !== "anon" && !members[x.kind].includes(x.role) && x.shown && !(x.role === "admin" && deskPage(x.path)));
ok("I3 a person who is not a member of a club never gets that club's workspace page (the platform admin: the 0.8.0 desk pages only, D-A1)", !bad.length, where(bad));
bad = m((x) => ["cedars", "other_club"].includes(x.kind) && members[x.kind].includes(x.role) && !x.path.endsWith("/payments") && !x.path.endsWith("/settings") && !x.shown && !(x.to && x.to.startsWith(x.path.split("/").slice(0, 3).join("/"))));
ok("I3b every workspace page answers each of its club's members (no error; a redirect stays in that workspace)", !bad.length, where(bad));
bad = m((x) => x.kind === "admin" && x.role !== "admin" && x.shown && !x.adminsOnly);
ok("I4 an admin page shows admin content to the platform admin only", !bad.length, where(bad));
bad = m((x) => x.kind === "admin" && x.role === "admin" && !x.path.endsWith("/monitoring") && (!x.shown || x.adminsOnly));
ok("I4b ...and the platform admin gets every admin page (monitoring: staging only, below)", !bad.length, where(bad));
bad = m((x) => x.private && !(x.kind === "cedars" && (members.cedars.includes(x.role) || (x.role === "admin" && deskPage(x.path)))));
ok("I5 a Cedars-only customer phone appears only in Cedars' pages, for its members (and the platform admin's recorded desk read, D-A1)", !bad.length, where(bad));
ok("I5b ...and the marker is real: it does appear on a Cedars workspace page for a member", m((x) => x.private).length > 0);
const before = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}'`));
await get(`/staff/${cedars}`, "admin");
const after = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}'`));
ok(`I5c the platform admin's read of Cedars' desk calendar is recorded (admin_support_access: ${before} → ${after})`, after > before);
const mon = m((x) => x.path === "/admin/monitoring"); console.log(`     (information: /admin/monitoring → ${[...new Set(mon.map((x) => x.status))].join(",")} for everybody here: the page exists on the staging website only, monitoringTest)`);
console.log(`\n${n} checks, ${fails} failed; matrix: ${matrix.length} answers in ${OUT}`);
console.log(fails === 0 ? "ROUTE MATRIX: PASS" : "ROUTE MATRIX: FAIL");
process.exit(fails === 0 ? 0 : 1);

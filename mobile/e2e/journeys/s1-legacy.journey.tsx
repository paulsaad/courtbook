/**
 * WS3 (11 Dec): S1 native compatibility. Candidate 9's OWN code (56e79127: lib/quote.ts, lib/reserve.ts, lib/bookings
 * reads, cancel) against the real local database at 080t (post-0135), with the legacy booking door as set by
 * e2e/journeys/s1-run.sh (LEGACY_DOOR = allowed | refused, checked here). Proves:
 *   L0 the app never calls a function S1 closes (hold_slot, book_at_desk): static inventory of every rpc name;
 *   L1 booking through the app works the same with the door open and closed (reserve_quoted);
 *   L2 the booking is readable (my_booking), cancellable (cancel_booking), and the slot is free again;
 *   L3 a direct call to the legacy door: open → books; closed → `update_required` and NO booking row (old 0.7.x client);
 *   L4 the recovery lookup (my_booking_by_token) works with the door closed.
 * Club seed-avail.sql (own club and courts), players F1–F3 of seed-s1.sql (used by no other journey).
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { jwt, realFetch } from "./localSupabase";
import { dbRows } from "./fixtures";
import { reserve } from "../../lib/reserve";
import { fetchQuote } from "../../lib/quote";

const CLUB = "c7000000-0000-4000-8000-0000000000c7";
const K1 = "c7100000-0000-4000-8000-0000000000c7", K2 = "c7200000-0000-4000-8000-0000000000c7";
const E = (n: number) => `f${n - 5}000000-0000-4000-8000-0000000000f${n - 5}`;   // E(6..8) → the seed-s1.sql players F1–F3
const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const as = (id: string) => createClient(env.API_URL, jwt({ role: "anon" }), { global: { headers: { Authorization: `Bearer ${token(id)}` }, fetch: realFetch }, auth: { persistSession: false } });
const door = process.env.LEGACY_DOOR ?? "";
const at = (ahead: number, hh: number) => { const d = new Date(Date.now() + 2 * 3600_000 + ahead * 86400_000).toISOString().slice(0, 10); return new Date(`${d}T${String(hh).padStart(2, "0")}:00:00+02:00`); };
const live = (court: string, start: Date) => dbRows<{ id: string; player_id: string; status: string }>(`bookings?court_id=eq.${court}&start_at=eq.${encodeURIComponent(start.toISOString())}&status=neq.cancelled&select=id,player_id,status`);
const hour = (s: Date) => new Date(s.getTime() + 3600_000);

test("L-door the run says which door, and the database agrees", async () => {
  expect(["allowed", "refused"]).toContain(door);
  const [s] = await dbRows<{ value: string }>(`app_settings?key=eq.legacy_booking&select=value`);
  expect(s?.value).toBe(door);
});

test("L0 candidate 9 never calls a function the S1 switch closes (every rpc name in app, lib, components, shared)", () => {
  const root = path.join(__dirname, "..", "..");
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.name === "node_modules" || e.name === "__tests__" ? [] : e.isDirectory() ? files(path.join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(d, e.name)] : []);
  const names = new Set<string>();
  for (const f of ["app", "lib", "components", "shared"].flatMap((d) => fs.existsSync(path.join(root, d)) ? files(path.join(root, d)) : [])) {
    if (f.endsWith(path.join("lib", "crash.ts"))) continue;   // names kept for crash-report URLs, not calls
    for (const m of fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").matchAll(/\.rpc\(\s*["'`]([a-z_0-9]+)["'`]/g)) names.add(m[1]);
  }
  expect(names.size).toBeGreaterThan(40);
  for (const legacy of ["hold_slot", "book_at_desk", "book_court"]) expect([legacy, names.has(legacy)]).toEqual([legacy, false]);
  expect(names.has("reserve_quoted")).toBe(true);
});

test("L1+L2 the app's own booking path: quote → reserve_quoted → readable → cancellable → slot free again", async () => {
  const start = at(11, 10), me = E(6);
  const q = await fetchQuote(K1, start, hour(start));
  expect(q.kind).toBe("ok");
  const r = await reserve({ token: randomUUID(), mode: "at_desk", clubId: CLUB, courtId: K1, start, end: hour(start), quote: q.kind === "ok" ? q.quote : null }, { auth: { token: token(me) }, waitMs: () => 50 });
  expect(r.kind).toBe("reserved");
  const rows = await live(K1, start);
  expect(rows).toHaveLength(1); expect(rows[0].player_id).toBe(me);
  const c = as(me);
  const mine = await c.rpc("my_booking", { p_booking: rows[0].id });
  expect(mine.error).toBeNull(); expect(JSON.stringify(mine.data)).toContain(rows[0].id);
  const cancel = await c.rpc("cancel_booking", { p_booking: rows[0].id });
  expect(cancel.error).toBeNull();
  expect(await live(K1, start)).toEqual([]);
  // the slot is offered again by the app's own availability read
  // (the same call as lib/queries.ts's club panel: club_slots(p_club, p_date, p_sport))
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(start);
  const slots = await c.rpc("club_slots", { p_club: CLUB, p_date: day, p_sport: "padel" });
  expect(slots.error).toBeNull();
  expect(JSON.stringify(slots.data)).toContain(start.toISOString().slice(0, 13));   // the cancelled hour is offered again
});

test("L3 an old client calling the legacy door directly: open → books; closed → update_required and no booking", async () => {
  const start = at(11, 12), me = E(7);
  const c = as(me);
  const r = await c.rpc("book_at_desk", { p_court: K2, p_start: start.toISOString(), p_end: hour(start).toISOString(), p_token: randomUUID() });
  if (door === "allowed") {
    expect(r.error).toBeNull();
    const rows = await live(K2, start); expect(rows).toHaveLength(1);
    await c.rpc("cancel_booking", { p_booking: rows[0].id });
  } else {
    expect(r.error?.message).toMatch(/update_required/);
    expect(await live(K2, start)).toEqual([]);
    const h = await c.rpc("hold_slot", { p_club: CLUB, p_court: K2, p_start: start.toISOString(), p_end: hour(start).toISOString(), p_token: randomUUID() });
    expect(h.error?.message).toMatch(/update_required/);
    expect(await live(K2, start)).toEqual([]);
  }
});

test("L4 the recovery lookup works whatever the door (my_booking_by_token)", async () => {
  const start = at(11, 14), me = E(8), tok = randomUUID();
  const q = await fetchQuote(K1, start, hour(start));
  const r = await reserve({ token: tok, mode: "at_desk", clubId: CLUB, courtId: K1, start, end: hour(start), quote: q.kind === "ok" ? q.quote : null }, { auth: { token: token(me) }, waitMs: () => 50 });
  expect([r.kind, r.kind === "reserved" ? "" : JSON.stringify(r)]).toEqual(["reserved", ""]);
  const found = await as(me).rpc("my_booking_by_token", { p_token: tok });
  expect(found.error).toBeNull(); expect(found.data).toBeTruthy();
  const stranger = await as(E(6)).rpc("my_booking_by_token", { p_token: tok });
  expect(JSON.stringify(stranger.data ?? null)).not.toContain((await live(K1, start))[0]?.id ?? "x");
  await as(me).rpc("cancel_booking", { p_booking: (await live(K1, start))[0].id });
});

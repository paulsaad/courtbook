/**
 * Booking-policy verification (16 Dec): the booking rules an owner now changes from the phone (Club information →
 * Booking rules: time grid, shortest and longest booking, cancellation notice, through lib/desk/manage saveSettings =
 * update_club_settings) are what the SERVER enforces on the player's real booking path (booking_quote →
 * reserve_quoted, the app's calls), and changing them never harms a booking already made. On a REAL local database
 * (0.9.0 schema + club090 fixture + 0150 + 0151 + 0152). LOCAL ONLY.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE } from "./fixtures/localdb/pgrest";
import { saveSettings, readClubProfile } from "../lib/desk/manage";
import type { RpcClient } from "../lib/desk/source";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(180_000);
const SCRATCH = "aux_booking_policy";
let db: LocalDb;
const CLUB = "c9000000-0000-4000-8000-0000000c0001", COURT = "c9000000-0000-4000-8000-00000000d101";
const OWNER = PEOPLE.owner, PLAYER = PEOPLE.player;

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);
  for (const f of ["0150_club_applications", "0151_staff_account_deletion", "0152_s9_internal_helper_grants"]) {
    await db.sql(readFileSync(join(__dirname, `../../supabase/migrations/${f}.sql`), "utf8"));
  }
  await db.sql(`update profiles set age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'app'), rules_accepted_at = coalesce(rules_accepted_at, now())`);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

/** Tomorrow at hh:mm in the club's time zone, as an ISO instant (from the database, so the zone rules are its own). */
async function at(hhmm: string, days = 1): Promise<string> {
  const [{ t }] = await db.sql<{ t: string }>(`select ((now() at time zone c.timezone)::date + $2::int + $1::time) at time zone c.timezone as t from clubs c where c.id = $3`, [hhmm, days, CLUB]);
  return new Date(t).toISOString();
}
/** A free two-hour window on the court, on the hour, from tomorrow on (the fixture keeps the court busy). */
async function freeTwoHours(): Promise<string> {
  const [{ t }] = await db.sql<{ t: string }>(`select s as t from clubs c,
      generate_series(((now() at time zone c.timezone)::date + 1 + time '08:00') at time zone c.timezone,
                      ((now() at time zone c.timezone)::date + 6 + time '20:00') at time zone c.timezone, interval '1 hour') s
     where c.id = $1 and (s at time zone c.timezone)::time between time '08:00' and time '20:00'
       and not exists (select 1 from bookings b where b.court_id = $2 and b.status in ('confirmed', 'pending')
                        and tstzrange(b.start_at, b.end_at) && tstzrange(s, s + interval '2 hours'))
       and not exists (select 1 from blocks k where k.court_id = $2 and tstzrange(k.start_at, k.end_at) && tstzrange(s, s + interval '2 hours'))
     order by s limit 1`, [CLUB, COURT]);
  return new Date(t).toISOString();
}
const addMin = (iso: string, m: number) => new Date(new Date(iso).getTime() + m * 60_000).toISOString();
let tok = 0;
const token = () => `5f0c2a54-0000-4000-8000-${String(++tok).padStart(12, "0")}`;
/** The app's path: booking_quote, then reserve_quoted with that quote. Returns the error text or the booking id. */
async function book(start: string, minutes: number): Promise<string> {
  const c = db.client(PLAYER);
  const q = await c.rpc("booking_quote", { p_court: COURT, p_start: start, p_end: addMin(start, minutes) });
  if (q.error) return `quote: ${(q.error as { message: string }).message}`;
  const r = await c.rpc("reserve_quoted", { p_court: COURT, p_start: start, p_end: addMin(start, minutes), p_token: token(), p_quote: q.data });
  if (r.error) return `reserve: ${(r.error as { message: string }).message}`;
  const row = Array.isArray(r.data) ? r.data[0] : r.data;
  return String((row as Record<string, unknown>)?.booking_id ?? (row as Record<string, unknown>)?.id ?? "ok");
}
// a refusal for the RULES, never for a taken time (each attempt is made on a window that is free)
const POLICY = /^(quote|reserve): (?!slot_taken)/;
const owner = () => db.client(OWNER) as unknown as RpcClient;

d("booking policy from the phone = what the server enforces", () => {
  it("baseline: the fixture's rules (30-min grid, 60–180 min) are enforced on the app's booking path", async () => {
    const p = await readClubProfile(owner(), CLUB);
    expect(p.ok && [p.value.slot_minutes, p.value.min_booking_minutes, p.value.max_booking_minutes]).toEqual([30, 60, 180]);
    const w = await freeTwoHours();
    expect(await book(w, 30)).toMatch(POLICY);                     // below the shortest (the time itself is free)
    expect(await book(w, 210)).toMatch(POLICY);                    // above the longest
    expect(await book(w, 90)).not.toMatch(/^(quote|reserve):/);
  });

  it("the owner tightens the rules from the phone: the next bookings follow them; the earlier 90-minute booking stays", async () => {
    expect(await saveSettings(owner(), CLUB, { slot_minutes: 60, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 24 })).toMatchObject({ ok: true });
    const w = await freeTwoHours();
    expect(await book(w, 90)).toMatch(POLICY);                     // 90 is no longer a whole 60-min slot
    expect(await book(addMin(w, 30), 60)).toMatch(POLICY);         // off the new grid
    expect(await book(w, 180)).toMatch(POLICY);                    // above the new longest
    expect(await book(w, 120)).not.toMatch(/^(quote|reserve):/);
    const [{ n }] = await db.sql<{ n: number }>(`select count(*)::int n from bookings where club_id = $1 and player_id = $2 and status in ('confirmed', 'pending')
      and extract(epoch from end_at - start_at) = 5400`, [CLUB, PLAYER]);
    expect(n).toBe(1);   // the booking made under the earlier rules is untouched
  });

  it("an impossible rule set is refused in words, and nothing changes", async () => {
    expect(await saveSettings(owner(), CLUB, { slot_minutes: 60, min_booking_minutes: 120, max_booking_minutes: 60 })).toMatchObject({ ok: false, code: "bad_settings" });
    expect(await saveSettings(owner(), CLUB, { slot_minutes: 90, min_booking_minutes: 60 })).toMatchObject({ ok: false, code: "bad_settings" });
    const p = await readClubProfile(owner(), CLUB);
    expect(p.ok && [p.value.slot_minutes, p.value.min_booking_minutes, p.value.max_booking_minutes, p.value.cancel_cutoff_hours]).toEqual([60, 60, 120, 24]);
  });

  it("a longer cancellation notice never applies to a booking already made (the shorter of the two counts)", async () => {
    const [{ cutoff }] = await db.sql<{ cutoff: number }>(`select cancel_cutoff_hours cutoff from bookings where club_id = $1 and player_id = $2 and extract(epoch from end_at - start_at) = 5400`, [CLUB, PLAYER]);
    expect(cutoff).toBe(6);   // recorded with the booking, under the rules of its time
    const src = (await db.sql<{ s: string }>(`select prosrc s from pg_proc where proname = 'cancel_booking'`))[0].s;
    expect(src).toMatch(/least\(b\.cancel_cutoff_hours/);   // 0127: least(booking's, club's now)
  });

  it("only managers and owners change the rules; a player cannot", async () => {
    expect(await saveSettings(db.client(PLAYER) as unknown as RpcClient, CLUB, { cancel_cutoff_hours: 0 })).toMatchObject({ ok: false });
    const p = await readClubProfile(owner(), CLUB);
    expect(p.ok && p.value.cancel_cutoff_hours).toBe(24);
  });
});

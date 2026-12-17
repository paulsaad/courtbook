/**
 * Booking-policy verification (16 Dec): the booking rules an owner now changes from the phone (Club information →
 * Booking rules: time grid, shortest and longest booking, cancellation notice, through lib/desk/manage saveSettings =
 * update_club_settings) are what the SERVER enforces on the player's real booking path (booking_quote →
 * reserve_quoted, the app's calls), and changing them never harms a booking already made. On a REAL local database
 * (0.9.0 schema + club090 fixture + 0150–0153). Also 0152 (cancellation notice ≤ 168 h; Report this club) through the
 * app's code. LOCAL ONLY.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE } from "./fixtures/localdb/pgrest";
import { saveSettings, readClubProfile } from "../lib/desk/manage";
import { reportContent } from "../lib/safety";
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
  for (const f of ["0150_club_applications", "0151_staff_account_deletion", "0152_club_reports_policy", "0153_s9_internal_helper_grants"]) {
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
async function book(start: string, minutes: number, court = COURT): Promise<string> {
  const c = db.client(PLAYER);
  const q = await c.rpc("booking_quote", { p_court: court, p_start: start, p_end: addMin(start, minutes) });
  if (q.error) return `quote: ${(q.error as { message: string }).message}`;
  const r = await c.rpc("reserve_quoted", { p_court: court, p_start: start, p_end: addMin(start, minutes), p_token: token(), p_quote: q.data });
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
    expect(cutoff).toBe(6);   // recorded with the booking (bookings_record_cutoff), under the rules of its time
  });

  it("functional (review 16 Dec): the owner lengthens the notice from 6 h to 24 h; a booking made under 6 h, cancelled 7–23 h ahead, still gets its refund; one made under 24 h does not", async () => {
    // a start between 7 and 23 hours from now, on the hour, inside opening hours, free for 60 minutes
    const free = async (not: string | null) => (await db.sql<{ t: string; court: string }>(`select s as t, k.id as court from clubs c
        join courts k on k.club_id = c.id and k.active,
        generate_series(date_trunc('hour', now()) + interval '8 hours', date_trunc('hour', now()) + interval '22 hours', interval '1 hour') s
       where c.id = $1 and (s at time zone c.timezone)::time between c.open_time and c.close_time - interval '1 hour'
         and ($2::timestamptz is null or s <> $2::timestamptz)
         and not exists (select 1 from bookings b where b.court_id = k.id and b.status in ('confirmed', 'pending')
                          and tstzrange(b.start_at, b.end_at) && tstzrange(s, s + interval '1 hour'))
         and not exists (select 1 from blocks x where x.court_id = k.id and tstzrange(x.start_at, x.end_at) && tstzrange(s, s + interval '1 hour'))
       order by s, k.sort limit 1`, [CLUB, not]))[0];
    /** The app's booking path, then a credit attached as a credits-era booking would have it (the refund is the visible effect). */
    const creditBooking = async (slot: { t: string; court: string }) => {
      const id = await book(new Date(slot.t).toISOString(), 60, slot.court);
      expect(id).not.toMatch(/^(quote|reserve):/);
      const [{ tx }] = await db.sql<{ tx: string }>(`insert into credit_transactions (profile_id, delta, kind, booking_id) values ($1, -1, 'booking', $2) returning id tx`, [PLAYER, id]);
      await db.sql(`update bookings set credit_tx_id = $1 where id = $2`, [tx, id]);
      return id;
    };
    const refunds = async (id: string) => (await db.sql<{ n: number }>(`select count(*)::int n from credit_transactions where booking_id = $1 and kind = 'refund'`, [id]))[0].n;

    await db.sql(`update clubs set max_upcoming_bookings = 20 where id = $1`, [CLUB]);   // setup: the earlier tests' bookings count too
    expect(await saveSettings(owner(), CLUB, { cancel_cutoff_hours: 6 })).toMatchObject({ ok: true });
    const t1 = await free(null);
    const early = await creditBooking(t1);                                        // made under 6 h
    expect(await saveSettings(owner(), CLUB, { cancel_cutoff_hours: 24 })).toMatchObject({ ok: true });   // the owner lengthens it
    const late = await creditBooking(await free(t1.t));                             // made under 24 h
    const recorded = await db.sql<{ id: string; c: number }>(`select id, cancel_cutoff_hours c from bookings where id = any($1::uuid[]) order by c`, [[early, late]]);
    expect(recorded.map((r) => [r.id, r.c])).toEqual([[early, 6], [late, 24]]);
    for (const id of [early, late]) {
      const r = await db.client(PLAYER).rpc("cancel_booking", { p_booking: id, p_club_caused: false });
      expect(r.error).toBeNull();
    }
    expect(await refunds(early)).toBe(1);   // 7–23 h ahead is outside its own 6-hour notice: refunded, the longer notice notwithstanding
    expect(await refunds(late)).toBe(0);    // inside the 24-hour notice it was made under: no refund
    await saveSettings(owner(), CLUB, { cancel_cutoff_hours: 24 });
  });

  it("only managers and owners change the rules; a player cannot", async () => {
    expect(await saveSettings(db.client(PLAYER) as unknown as RpcClient, CLUB, { cancel_cutoff_hours: 0 })).toMatchObject({ ok: false });
    const p = await readClubProfile(owner(), CLUB);
    expect(p.ok && p.value.cancel_cutoff_hours).toBe(24);
  });
});

d("0152 through the app's code (Main's migration, Paul 16 Dec)", () => {
  it("cancellation notice: 168 hours accepted, 169 refused by the server in the app's words, and the value is unchanged", async () => {
    expect(await saveSettings(owner(), CLUB, { cancel_cutoff_hours: 168 })).toMatchObject({ ok: true });
    expect(await saveSettings(owner(), CLUB, { cancel_cutoff_hours: 169 })).toMatchObject({ ok: false, code: "bad_cutoff", text: "The cancellation notice must be between 0 and 168 hours (7 days)." });
    const p = await readClubProfile(owner(), CLUB);
    expect(p.ok && p.value.cancel_cutoff_hours).toBe(168);
    expect(await saveSettings(owner(), CLUB, { cancel_cutoff_hours: 6 })).toMatchObject({ ok: true });
    const [{ dflt }] = await db.sql<{ dflt: string }>(`select column_default dflt from information_schema.columns where table_name = 'clubs' and column_name = 'cancel_cutoff_hours'`);
    expect(dflt).toBe("6");   // a new club starts at six hours
  });

  it("Report this club: a player's report reaches the moderation queue once; the club's own staff and unknown clubs are refused", async () => {
    const as = (who: string) => (fn: string, args: Record<string, unknown>) => db.client(who).rpc(fn, args);
    expect(await reportContent("club", CLUB, "danger", "  Broken glass by court 1 ", as(PLAYER))).toBeNull();
    expect(await reportContent("club", CLUB, "danger", "Again", as(PLAYER))).toBeNull();   // a repeat joins the open report
    const rows = await db.sql<{ target_kind: string; profile_id: string | null; reason: string; note: string; status: string }>(
      `select target_kind, profile_id, reason, note, status from reports where reporter_id = $1 and target_kind = 'club' and target_key = $2`, [PLAYER, CLUB]);
    expect(rows).toEqual([{ target_kind: "club", profile_id: null, reason: "danger", note: "Broken glass by court 1", status: "open" }]);
    for (const staff of [OWNER, PEOPLE.manager, PEOPLE.receptionist]) {
      expect((await reportContent("club", CLUB, "spam", "", as(staff)))?.reason).toBe("bad_target");
    }
    expect((await reportContent("club", "c9000000-0000-4000-8000-0000000c0fff", "spam", "", as(PLAYER)))?.reason).toBe("not_found");
    const { error } = await db.client(PLAYER).rpc("report_content", { p_kind: "club", p_target: CLUB, p_reason: "photo", p_note: null });
    expect((error as { message: string }).message).toBe("bad_reason");
  });
});

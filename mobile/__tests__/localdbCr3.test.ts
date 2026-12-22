/**
 * CR-3 (Paul, 21 Dec): one player never has two overlapping CONFIRMED lessons, whatever the coaches; enforced by the
 * database (lesson_participants_player_no_overlap + the occupancy trigger under the player's lock), not by a check.
 * Real concurrency (separate pool connections), the app's own calls. Was: INTEGRATION (aux/096-integration, 20 Dec): player-initiated coach booking through the APP's own code
 * (lib/coach/requests.ts: requestLesson, readRequests, withdrawRequest, decideRequest, startOptions) on a REAL local
 * database: the s8 template + this tree's release stage (0150–0162) + Main's development 0163_lesson_requests.
 * Paul's provisional rules (20 Dec): coach acceptance; expiry least(sent + 24 h, start); 3 waiting per player; 1 waiting
 * per player-coach pair; individual lessons only; withdraw; no payment; acceptance never creates overlapping lessons.
 * Every refusal reaches the player or the coach in the app's own words (never "That didn't work"). LOCAL ONLY.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, releaseStageAboveS8 } from "./fixtures/localdb/pgrest";
import { decideRequest, freeStarts, readFreeTimes, readRequests, requestLesson, REQUEST_WORDS, withdrawRequest, type RpcClient } from "../lib/coach/requests";
import { decideClubCoach, readClubCoaches, removeGuestDetails } from "../lib/desk/manage";
import { clubLocalToUtc, todayIn, shiftDate } from "@shared/time";

const MIG_DIR = join(__dirname, "../../supabase/migrations");
const HAS_0163 = existsSync(join(MIG_DIR, "0163_lesson_requests.sql"));
const TEMPLATE = dbName();
const d = TEMPLATE && HAS_0163 ? describe : describe.skip;
jest.setTimeout(240_000);
const SCRATCH = "aux_cr3";
let db: LocalDb;
const MIG = (f: string) => readFileSync(join(MIG_DIR, `${f}.sql`), "utf8");
const as = (sub: string): RpcClient => ({ rpc: (fn, args) => db.client(sub).rpc(fn, args) });
const uuid = () => require("node:crypto").randomUUID() as string;   // eslint-disable-line @typescript-eslint/no-require-imports
const TZ = "Asia/Beirut";
const day = (n: number) => shiftDate(todayIn(TZ), n);
const at = (n: number, hhmm: string) => clubLocalToUtc(day(n), hhmm, TZ);

let seq = 0;
async function person(name: string): Promise<string> {
  const id = uuid();
  await db.sql(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())`, [id, `${name}.${++seq}@req.test`]);
  await db.sql(`update profiles set name = $2, age_confirmed_at = now(), age_confirmed_via = 'app', rules_accepted_at = now() where id = $1`, [id, name]);
  return id;
}
async function coach(name: string): Promise<{ user: string; coach: string; offer: string; group: string }> {
  const user = await person(name);
  const [{ id }] = await db.sql<{ id: string }>(`insert into coaches (profile_id, sports, levels, price_usd, independent_at, active)
    values ($1, '{padel}', '{beginner}', 25, now(), true) returning id`, [user]);
  const week = Array.from({ length: 7 }, (_, w) => ({ weekday: w, start: "08:00", end: "22:00" }));
  const h = await as(user).rpc("set_coach_hours", { p_weekly: week });
  if (h.error) throw new Error(`set_coach_hours: ${JSON.stringify(h.error)}`);
  const [{ id: offer }] = await db.sql<{ id: string }>(`insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ($1, 'individual', 'padel', 60, 25, 1, true) returning id`, [id]);
  const [{ id: group }] = await db.sql<{ id: string }>(`insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ($1, 'group', 'padel', 60, 15, 4, true) returning id`, [id]);
  return { user, coach: id, offer, group };
}
const send = (player: string, c: { coach: string; offer: string }, start: Date, token = uuid(), note = "") =>
  requestLesson({ coachId: c.coach, offeringId: c.offer, start, placeClubId: null, note, token }, as(player));

beforeAll(async () => {
  if (!TEMPLATE || !HAS_0163) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);
  await db.sql(`create schema if not exists extensions; alter extension pgcrypto set schema extensions`);
  // s14 (21 Dec): the release stage itself now holds 0163 (and 0164); before it, 0163 was appended here
  const stage = releaseStageAboveS8();
  for (const f of stage.includes("0163_lesson_requests") ? stage : [...stage, "0163_lesson_requests"]) await db.sql(`set role postgres;\n${MIG(f)}\n;reset role;`);
});
afterAll(async () => { if (TEMPLATE && HAS_0163) { await db.end(); await LocalDb.drop(SCRATCH); } });

type Snap = { lessons: string; parts: string; clients: string; notices: string; req: string };
async function snap(player: string, coachRow: string, reqId: string): Promise<Snap> {
  const [r] = await db.sql<Snap>(`select
    (select count(*) from lessons where coach_id = $2)::text lessons,
    (select count(*) from lesson_participants lp join lessons l on l.id = lp.lesson_id where l.coach_id = $2)::text parts,
    (select count(*) from coach_clients where coach_id = $2)::text clients,
    (select count(*) from notifications where profile_id = $1)::text notices,
    (select status || '/' || rev from lesson_requests where id = $3) req`, [player, coachRow, reqId]);
  return r;
}
const W = REQUEST_WORDS as Record<string, string>;
const reqOf = async (k: { user: string }, id: string) => { const t = await readRequests(as(k.user)); return t.available ? t.toMe.find((r) => r.id === id)! : null; };
const sendOk = async (p: string, k: { coach: string; offer: string }, start: Date) => { const s = await send(p, k, start); if (!s.ok) throw new Error(`send refused: ${s.code}`); return s.value; };

d("CR-3: the database refuses a second confirmed lesson for the same player at an overlapping time, whatever the coach", () => {
  it("two coaches accept the same player at the SAME instant for the same hour: exactly one lesson; the other is refused in the coach's words and leaves nothing behind", async () => {
    for (let round = 0; round < 5; round++) {
      const a = await coach(`SA${round}`), b = await coach(`SB${round}`); const p = await person(`Same${round}`);
      const ra = await sendOk(p, a, at(10 + round, "10:00")), rb = await sendOk(p, b, at(10 + round, "10:00"));   // two waiting requests, same time: allowed
      const [qa, qb] = [await reqOf(a, ra), await reqOf(b, rb)];
      const before = { a: await snap(p, a.coach, ra), b: await snap(p, b.coach, rb) };
      const out = await Promise.all([decideRequest(qa!, true, null, as(a.user)), decideRequest(qb!, true, null, as(b.user))]);
      expect(out.filter((o) => o.ok)).toHaveLength(1);
      const lost = out.findIndex((o) => !o.ok);
      expect(out[lost]).toEqual({ ok: false, code: "client_time_taken", text: W.client_time_taken });
      // atomic: the refused coach's side is exactly as before (no lesson, participant, client row, notice to the player from it, request unchanged)
      const [loser, rid, prev] = lost === 0 ? [a, ra, before.a] : [b, rb, before.b];
      const after = await snap(p, loser.coach, rid);
      expect([after.lessons, after.parts, after.clients, after.req]).toEqual([prev.lessons, prev.parts, prev.clients, prev.req]);
      const [{ n }] = await db.sql<{ n: string }>(`select count(*)::text n from lesson_participants where player_id = $1`, [p]);
      expect(n).toBe("1");
    }
  });

  it("partial overlaps are refused (starts inside, ends inside, contains, inside); identical times refused; back-to-back allowed on both sides", async () => {
    const base = await coach("Base"); const p = await person("Edges");
    const id0 = await sendOk(p, base, at(20, "10:00"));                       // 10:00–11:00 confirmed
    expect((await decideRequest((await reqOf(base, id0))!, true, null, as(base.user))).ok).toBe(true);
    const cases: [string, number, boolean][] = [["09:30", 60, false], ["10:30", 60, false], ["09:30", 120, false], ["10:00", 60, false],
      ["09:00", 60, true], ["11:00", 60, true]];
    for (const [hm, mins, allowed] of cases) {
      const k = await coach(`E${hm.replace(":", "")}${mins}`);
      if (mins !== 60) await db.sql(`update coach_offerings set minutes = $2 where id = $1`, [k.offer, mins]);
      // the early courtesy check refuses the overlapping ones already when the player asks (player's words)
      const s = await send(p, k, at(20, hm));
      if (!allowed) { expect([hm, s]).toEqual([hm, { ok: false, code: "player_time_taken", text: W.player_time_taken }]); continue; }
      expect([hm, s.ok]).toEqual([hm, true]);
      expect([hm, (await decideRequest((await reqOf(k, s.ok ? s.value : ""))!, true, null, as(k.user))).ok]).toEqual([hm, true]);
    }
    const [{ n }] = await db.sql<{ n: string }>(`select count(*)::text n from lesson_participants where player_id = $1`, [p]);
    expect(n).toBe("3");   // 09:00, 10:00, 11:00
  });

  it("the guarantee is at acceptance, not the early check: requests sent BEFORE the first lesson existed, then overlapping accepts, are refused", async () => {
    const p = await person("Late"); const ks = [await coach("L1"), await coach("L2"), await coach("L3")];
    const ids = [await sendOk(p, ks[0], at(21, "10:00")), await sendOk(p, ks[1], at(21, "10:30")), await sendOk(p, ks[2], at(21, "09:30"))];
    expect((await decideRequest((await reqOf(ks[0], ids[0]))!, true, null, as(ks[0].user))).ok).toBe(true);
    for (const i of [1, 2]) expect(await decideRequest((await reqOf(ks[i], ids[i]))!, true, null, as(ks[i].user))).toEqual({ ok: false, code: "client_time_taken", text: W.client_time_taken });
    // both refused requests are still waiting (the coaches can decline them)
    const m = await readRequests(as(p));
    expect(m.available && m.mine.filter((r) => r.status === "pending").map((r) => r.coach_id).sort()).toEqual([ks[1].coach, ks[2].coach].sort());
  });

  it("a cancelled lesson no longer occupies the player: after the coach cancels, another coach's lesson at that time is accepted", async () => {
    const a = await coach("CxA"), b = await coach("CxB"); const p = await person("Rebook");
    const ra = await sendOk(p, a, at(22, "10:00"));
    const lid = await decideRequest((await reqOf(a, ra))!, true, null, as(a.user));
    const rb = await sendOk(p, b, at(22, "11:00"));   // something else first, so b's request is not refused early later
    await withdrawRequest(rb, as(p));
    expect(await send(p, b, at(22, "10:00"))).toEqual({ ok: false, code: "player_time_taken", text: W.player_time_taken });
    const [{ rev }] = await db.sql<{ rev: number }>(`select rev from lessons where id = $1`, [lid.ok ? lid.value : ""]);
    const c = await as(a.user).rpc("cancel_lesson", { p_lesson: lid.ok ? lid.value : "", p_rev: rev, p_reason: "Rain" });
    expect(c.error).toBeNull();
    const again = await sendOk(p, b, at(22, "10:00"));
    expect((await decideRequest((await reqOf(b, again))!, true, null, as(b.user))).ok).toBe(true);
  });

  it("every path is covered by the database, not only requests: a coach-made lesson for a linked client at an overlapping time is refused", async () => {
    const a = await coach("PathA"), b = await coach("PathB"); const p = await person("Linked");
    const ra = await sendOk(p, a, at(23, "10:00"));
    expect((await decideRequest((await reqOf(a, ra))!, true, null, as(a.user))).ok).toBe(true);
    // coach B already has this player as a linked client (as after an earlier accepted request)
    const [{ id: cl }] = await db.sql<{ id: string }>(`insert into coach_clients (coach_id, profile_id, name) values ($1, $2, 'Linked') returning id`, [b.coach, p]);
    const r = await as(b.user).rpc("create_lesson", { p_kind: "individual", p_sport: "padel", p_start: at(23, "10:30").toISOString(), p_minutes: 60, p_capacity: 1,
      p_place_club: null, p_place_text: "Court 2", p_booking: null, p_clients: [cl], p_price: 25 });
    expect(String((r.error as { message?: string } | null)?.message ?? "")).toMatch(/client_time_taken/);
    const [{ n }] = await db.sql<{ n: string }>(`select count(*)::text n from lessons where coach_id = $1`, [b.coach]);
    expect(n).toBe("0");   // the whole call rolled back: no lesson left without its participant
    // and with the constraint itself: even a direct write by the service role cannot create the overlap
    await db.sql(`alter table lesson_participants disable trigger lesson_participants_occupancy`);
    try {
      await expect(db.sql(`with l as (insert into lessons (coach_id, kind, sport, during, capacity)
          values ($1, 'individual', 'padel', tstzrange($2::timestamptz, $2::timestamptz + interval '1 hour', '[)'), 1) returning id, during)
        insert into lesson_participants (lesson_id, client_id, price_usd, player_id, player_during) select l.id, $3, 25, $4, l.during from l`,
        [b.coach, at(23, "10:15").toISOString(), cl, p])).rejects.toThrow(/lesson_participants_player_no_overlap/);
    } finally { await db.sql(`alter table lesson_participants enable trigger lesson_participants_occupancy`); }
  });

  it("linking a client whose lessons with that coach clash with the player's other lessons: refused in the player's words; nothing linked", async () => {
    const a = await coach("LinkA"), b = await coach("LinkB"); const p = await person("Linker");
    const ra = await sendOk(p, a, at(24, "10:00"));
    expect((await decideRequest((await reqOf(a, ra))!, true, null, as(a.user))).ok).toBe(true);
    // coach B keeps the player as an UNLINKED client with a lesson at 10:30 (allowed: an unlinked client occupies nobody)
    const [{ id: cl }] = await db.sql<{ id: string }>(`insert into coach_clients (coach_id, name) values ($1, 'Walk-in') returning id`, [b.coach]);
    const mk = await as(b.user).rpc("create_lesson", { p_kind: "individual", p_sport: "padel", p_start: at(24, "10:30").toISOString(), p_minutes: 60, p_capacity: 1,
      p_place_club: null, p_place_text: "Court 1", p_booking: null, p_clients: [cl], p_price: 20 });
    expect(mk.error).toBeNull();
    const code = await as(b.user).rpc("coach_client_link_code", { p_id: cl });
    expect(code.error).toBeNull();
    const r = await as(p).rpc("accept_coach_client_link", { p_code: code.data });
    expect(String((r.error as { message?: string } | null)?.message ?? JSON.stringify(r.data))).toMatch(/link_time_taken/);
    const [{ who }] = await db.sql<{ who: string | null }>(`select profile_id::text who from coach_clients where id = $1`, [cl]);
    expect(who).toBeNull();
    const [{ n }] = await db.sql<{ n: string }>(`select count(*)::text n from lesson_participants where player_id = $1`, [p]);
    expect(n).toBe("1");
  });

  it("a player leaving a group lesson (leave_lesson) changes only their own place: the court booking, the other player and the lesson stay; their time is free again", async () => {
    const k = await coach("Leave"); const p1 = await person("Leaver"), p2 = await person("Stayer");
    const link = async (p: string, name: string) => (await db.sql<{ id: string }>(`insert into coach_clients (coach_id, profile_id, name) values ($1, $2, $3) returning id`, [k.coach, p, name]))[0].id;
    const [c1, c2] = [await link(p1, "Leaver"), await link(p2, "Stayer")];
    const mk = await as(k.user).rpc("create_lesson", { p_kind: "group", p_sport: "padel", p_start: at(26, "10:00").toISOString(), p_minutes: 60, p_capacity: 4,
      p_place_club: null, p_place_text: "Court 1", p_booking: null, p_clients: [c1, c2], p_price: 15 });
    expect(mk.error).toBeNull();
    const lesson = mk.data as string;
    // a court booking linked to the lesson (any booking of the template; linked as the service role, as the coach's booking would be)
    const [bk] = await db.sql<{ id: string }>(`select id from bookings order by id limit 1`);
    await db.sql(`update lessons set booking_id = $2 where id = $1`, [lesson, bk.id]);
    const snapBooking = async () => (await db.sql<{ j: string }>(`select to_jsonb(b)::text j from bookings b where id = $1`, [bk.id]))[0].j;
    const before = await snapBooking();
    const r = await as(p1).rpc("leave_lesson", { p_lesson: lesson });
    expect(r.error).toBeNull();
    expect(await snapBooking()).toBe(before);                                   // the court booking is untouched
    const rows = await db.sql<{ client_id: string; status: string; player_id: string | null }>(`select client_id, status, player_id::text from lesson_participants where lesson_id = $1 order by status`, [lesson]);
    expect(rows.find((x) => x.client_id === c2)).toMatchObject({ status: "in", player_id: p2 });   // the other player keeps the place and the occupancy
    expect(rows.find((x) => x.client_id === c1)).toMatchObject({ status: "left", player_id: null });   // CR-3: the leaver's time is free
    const [l] = await db.sql<{ status: string; booking_id: string }>(`select status, booking_id::text from lessons where id = $1`, [lesson]);
    expect(l).toEqual({ status: "scheduled", booking_id: bk.id });               // the lesson goes on, still with its court
    // the time is really free for the leaver: another coach's request at the same time is accepted
    const other = await coach("Other");
    const ro = await sendOk(p1, other, at(26, "10:00"));
    expect((await decideRequest((await reqOf(other, ro))!, true, null, as(other.user))).ok).toBe(true);
    // the coach is told once
    const n1 = (await db.sql<{ n: string }>(`select count(*)::text n from notifications where lesson_id = $1 and kind = 'lesson_left'`, [lesson]))[0].n;
    expect(n1).toBe("1");
  });

  it("club-side coach listing from the app (parity with the website): staff approve, decline and remove; outsiders are refused; a raced decision reads as changed", async () => {
    const [{ id: clubId }] = await db.sql<{ id: string }>(`select id from clubs order by id limit 1`);
    const manager = await person("ClubMgr"), outsider = await person("Outsider");
    await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'manager')`, [clubId, manager]);
    const a = await coach("ListA"), b = await coach("ListB");
    await db.sql(`insert into coach_clubs (coach_id, club_id) values ($1, $3), ($2, $3)`, [a.coach, b.coach, clubId]);
    const asDesk = (sub: string) => ({ rpc: (fn: string, args: Record<string, unknown>) => db.client(sub).rpc(fn, args) }) as never;
    const mine = (await readClubCoaches(asDesk(manager), clubId));
    expect(mine.ok && mine.value.filter((k) => [a.coach, b.coach].includes(k.coach_id)).map((k) => k.status)).toEqual(["pending", "pending"]);
    // an outsider sees nothing and cannot decide
    const theirs = await readClubCoaches(asDesk(outsider), clubId);
    expect(theirs.ok && theirs.value.length).toBe(0);
    expect((await decideClubCoach(asDesk(outsider), clubId, a.coach, true)).ok).toBe(false);
    // approve A, decline B
    expect((await decideClubCoach(asDesk(manager), clubId, a.coach, true)).ok).toBe(true);
    expect((await decideClubCoach(asDesk(manager), clubId, b.coach, false)).ok).toBe(true);
    const st = await db.sql<{ coach_id: string; status: string }>(`select coach_id::text, status from coach_clubs where club_id = $1 and coach_id = any($2::uuid[]) order by status`, [clubId, [a.coach, b.coach]]);
    expect(Object.fromEntries(st.map((r) => [r.coach_id, r.status]))).toEqual({ [a.coach]: "approved", [b.coach]: "declined" });
    // deciding B again (already declined) reads as "changed", not as the owner-only publish words
    const again = await decideClubCoach(asDesk(manager), clubId, b.coach, true);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe("changed");
    // remove the listed coach
    expect((await decideClubCoach(asDesk(manager), clubId, a.coach, false)).ok).toBe(true);
    const [{ status }] = await db.sql<{ status: string }>(`select status from coach_clubs where club_id = $1 and coach_id = $2`, [clubId, a.coach]);
    expect(status).toBe("removed");
  });

  it("a walk-in's privacy removal from the app (parity with the website): only the ticked finished walk-in bookings change; refusals change nothing; a resent attempt never removes twice", async () => {
    const [{ id: clubId }] = await db.sql<{ id: string }>(`select id from clubs order by id limit 1`);
    const [{ id: court }] = await db.sql<{ id: string }>(`select id from courts where club_id = $1 order by id limit 1`, [clubId]);
    const manager = await person("RmMgr"), reception = await person("RmDesk"), outsider = await person("RmOut"), player = await person("RmPlayer");
    await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'manager'), ($1, $3, 'receptionist')`, [clubId, manager, reception]);
    const mk = async (daysAgo: number, hour: number, extra: { cancelled?: boolean; player?: string } = {}) => {
      const [{ id }] = await db.sql<{ id: string }>(`insert into bookings (club_id, court_id, player_id, guest_name, guest_phone, start_at, end_at, status, source, created_by, price_usd, fee_usd)
        values ($1, $2, $3, $4, $5, date_trunc('day', now()) - make_interval(days => $6) + make_interval(hours => $7), date_trunc('day', now()) - make_interval(days => $6) + make_interval(hours => $7 + 1),
                'confirmed', $8, $9, 0, 0) returning id`,
        [clubId, court, extra.player ?? null, extra.player ? null : "Rana Walkin", extra.player ? null : "+96170000111", daysAgo, hour, extra.player ? "app" : "staff", manager]);
      if (extra.cancelled) await db.sql(`update bookings set status = 'cancelled', cancelled_at = start_at - interval '1 hour' where id = $1`, [id]);
      return id;
    };
    const past1 = await mk(400, 12, { cancelled: true }), past2 = await mk(401, 12), ahead = await mk(-40, 12), app = await mk(402, 12, { player });
    const asDesk = (sub: string) => ({ rpc: (fn: string, args: Record<string, unknown>) => db.client(sub).rpc(fn, args) }) as never;
    const rows = async () => Object.fromEntries((await db.sql<{ id: string; g: string }>(`select id::text, coalesce(guest_name, '-') || '/' || coalesce(guest_phone, '-') || '/' || price_usd::text || '/' || start_at::text g
      from bookings where id = any($1::uuid[])`, [[past1, past2, ahead, app]])).map((r) => [r.id, r.g]));
    const before = await rows();
    const ask = (who: string, bookings: string[], request = uuid(), identity = "seen_in_person") =>
      removeGuestDetails(asDesk(who), clubId, { bookings, reason: "asked_at_desk", identity, request });
    // refused, each in words, and nothing changes: reception, an outsider, an upcoming booking, an app player's booking, no identity check
    for (const [who, ids, code] of [[reception, [past1], "forbidden"], [outsider, [past1], "forbidden"], [manager, [past1, ahead], "has_upcoming_bookings"], [manager, [app], "use_account_deletion"]] as const) {
      const r = await ask(who, [...ids]);
      expect(r.ok).toBe(false);
      if (!r.ok) { expect(r.code).toBe(code); expect(r.text).not.toMatch(/didn't work|Something went wrong/i); }
    }
    const noId = await ask(manager, [past1], uuid(), "");
    expect(noId.ok).toBe(false);
    expect(await rows()).toEqual(before);
    // the manager removes the two finished walk-in bookings: only those lose name and phone; amounts and dates stay
    const R = uuid();
    const done = await ask(manager, [past1, past2], R);
    expect(done.ok).toBe(true);
    const after = await rows();
    for (const id of [past1, past2]) expect(after[id]).toBe(before[id].replace("Rana Walkin/+96170000111", "Removed customer/-"));
    expect(after[ahead]).toBe(before[ahead]);
    expect(after[app]).toBe(before[app]);
    // the same attempt resent (a lost answer): the same result, nothing more; a different set under the same attempt: refused
    const again = await ask(manager, [past1, past2], R);
    expect(again.ok && done.ok && again.value.reference).toBe(done.ok && done.value.reference);
    const conflict = await ask(manager, [past1], R);
    expect(conflict.ok).toBe(false);
    // a new attempt on an already-removed booking: refused, nothing changes
    const twice = await ask(manager, [past1], uuid());
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.code).toBe("already_removed");
    expect(await rows()).toEqual(after);
  });

  it("two coaches move group lessons sharing the same two players at the same moment, 20 rounds: never a deadlock (players locked in id order), each move whole", async () => {
    const a = await coach("GA"), b = await coach("GB"); const p1 = await person("G1"), p2 = await person("G2");
    const link = async (k: { coach: string }, p: string, name: string) => (await db.sql<{ id: string }>(`insert into coach_clients (coach_id, profile_id, name) values ($1, $2, $3) returning id`, [k.coach, p, name]))[0].id;
    const [a1, a2, b1, b2] = [await link(a, p1, "G1"), await link(a, p2, "G2"), await link(b, p1, "G1"), await link(b, p2, "G2")];
    const mkGroup = async (k: { user: string }, clients: string[], hm: string) => {
      const r = await as(k.user).rpc("create_lesson", { p_kind: "group", p_sport: "padel", p_start: at(25, hm).toISOString(), p_minutes: 60, p_capacity: 4,
        p_place_club: null, p_place_text: "Court", p_booking: null, p_clients: clients, p_price: 15 });
      if (r.error) throw new Error(JSON.stringify(r.error)); return r.data as string;
    };
    const la = await mkGroup(a, [a1, a2], "08:00"), lb = await mkGroup(b, [b2, b1], "12:00");   // opposite listing orders
    const errs: string[] = [];
    for (let round = 0; round < 20; round++) {
      const [ra, rb] = await db.sql<{ id: string; rev: number }>(`select id, rev from lessons where id = any($1::uuid[]) order by id = $2 desc`, [[la, lb], la]);
      const hmA = round % 2 ? "08:00" : "09:00", hmB = round % 2 ? "12:00" : "13:00";
      const mv = (k: { user: string }, id: string, rev: number, hm: string) => as(k.user).rpc("update_lesson", { p_lesson: id, p_rev: rev, p_start: at(25, hm).toISOString(),
        p_minutes: 60, p_capacity: 4, p_place_club: null, p_place_text: "Court", p_booking: null, p_note: null });
      const out = await Promise.all([mv(a, ra.id, ra.rev, hmA), mv(b, rb.id, rb.rev, hmB)]);
      for (const o of out) if (o.error) errs.push(String((o.error as { code?: string; message?: string }).code ?? "") + " " + String((o.error as { message?: string }).message ?? ""));
    }
    expect(errs).toEqual([]);
    const [{ n }] = await db.sql<{ n: string }>(`select count(*)::text n from lesson_participants where player_id in ($1, $2)`, [p1, p2]);
    expect(n).toBe("4");
  });
});

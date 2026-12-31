/**
 * INTEGRATION (aux/096-integration, 20 Dec): player-initiated coach booking through the APP's own code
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
import { clubLocalToUtc, todayIn, shiftDate } from "@shared/time";

const MIG_DIR = join(__dirname, "../../supabase/migrations");
const HAS_0163 = existsSync(join(MIG_DIR, "0163_lesson_requests.sql"));
const TEMPLATE = dbName();
const d = TEMPLATE && HAS_0163 ? describe : describe.skip;
jest.setTimeout(240_000);
const SCRATCH = "aux_coach_requests";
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
  await db.sql(`create schema if not exists extensions; alter extension pgcrypto set schema extensions`);   // as the hosted projects (0159 note)
  // s14 (21 Dec): the release stage itself now holds 0163 (and 0164); before it, 0163 was appended here
  const stage = releaseStageAboveS8();
  for (const f of stage.includes("0163_lesson_requests") ? stage : [...stage, "0163_lesson_requests"]) await db.sql(`set role postgres;\n${MIG(f)}\n;reset role;`);
});
afterAll(async () => { if (TEMPLATE && HAS_0163) { await db.end(); await LocalDb.drop(SCRATCH); } });

d("coach requests through the app on the real database (0163)", () => {
  it("send → both sides read it through the app's parser; the same token is the same request; the coach accepts → a lesson; no payment", async () => {
    const k = await coach("Rami"); const p = await person("Maya");
    const tok = uuid();
    const a = await send(p, k, at(2, "10:00"), tok, "first lesson");
    const b = await send(p, k, at(2, "10:00"), tok, "first lesson");
    expect(a).toEqual({ ok: true, value: expect.any(String) });
    expect(b).toEqual(a);
    const mine = await readRequests(as(p)); const toMe = await readRequests(as(k.user));
    if (!mine.available || !toMe.available) throw new Error("not available");
    expect(mine.mine).toHaveLength(1);
    const r = mine.mine[0];
    expect([r.status, r.role, r.coach_name, r.minutes, r.price_cents, r.note]).toEqual(["pending", "player", "Rami", 60, 2500, "first lesson"]);
    // expiry: least(sent + 24 h, start); the start is 2 days ahead, so 24 h after sending (within a minute of now + 24 h)
    expect(Math.abs(Date.parse(r.expires_at) - (Date.now() + 24 * 3600e3))).toBeLessThan(120_000);
    expect(toMe.toMe.map((x) => [x.id, x.role, x.player_name])).toEqual([[r.id, "coach", "Maya"]]);
    const acc = await decideRequest(toMe.toMe[0], true, null, as(k.user));
    expect(acc).toEqual({ ok: true, value: expect.any(String) });
    const [l] = await db.sql<{ kind: string; source: string; status: string; price: string; paid: string }>(`select l.kind, l.source, l.status, lp.price_usd::text price, lp.paid_usd::text paid
      from lessons l join lesson_participants lp on lp.lesson_id = l.id where l.id = $1`, [acc.ok ? acc.value : ""]);
    expect(l).toEqual({ kind: "individual", source: "player", status: "scheduled", price: "25.00", paid: "0.00" });
    const after = await readRequests(as(p));
    expect(after.available && after.mine[0].status).toBe("accepted");
  });

  it("a short lesson ahead (expiry at the start): expires_at is the start itself", async () => {
    const k = await coach("Short"); const p = await person("Soon");
    const start = new Date(Math.ceil((Date.now() + 2 * 3600e3) / 1800e3) * 1800e3);   // about 2 h ahead, on a half hour
    const hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start);
    if (hhmm < "08:00" || hhmm > "21:00") return;   // outside the coach's hours at this test time: nothing to check
    const s = await send(p, k, start);
    expect(s.ok).toBe(true);
    const m = await readRequests(as(p));
    expect(m.available && Date.parse(m.mine[0].expires_at)).toBe(start.getTime());
  });

  it("one waiting request per player-coach pair, and 3 in all: refused in the app's words", async () => {
    const [k1, k2, k3, k4] = [await coach("A1"), await coach("A2"), await coach("A3"), await coach("A4")];
    const p = await person("Busy");
    expect((await send(p, k1, at(3, "10:00"))).ok).toBe(true);
    expect(await send(p, k1, at(4, "10:00"))).toEqual({ ok: false, code: "request_limit_coach", text: REQUEST_WORDS.request_limit_coach });
    expect((await send(p, k2, at(3, "11:00"))).ok).toBe(true);
    expect((await send(p, k3, at(3, "12:00"))).ok).toBe(true);
    expect(await send(p, k4, at(3, "13:00"))).toEqual({ ok: false, code: "request_limit", text: REQUEST_WORDS.request_limit });
    // withdrawing one frees a place, and the pair rule then allows the same coach again
    const m = await readRequests(as(p));
    const w = m.available ? m.mine.find((x) => x.coach_id === k1.coach)! : null;
    expect(await withdrawRequest(w!.id, as(p))).toEqual({ ok: true, value: null });
    expect((await send(p, k1, at(5, "10:00"))).ok).toBe(true);
  });

  it("two waiting requests to one coach sent at the same moment: exactly one is stored (pair rule under concurrency)", async () => {
    const k = await coach("Race"); const p = await person("Twice");
    const out = await Promise.all([send(p, k, at(6, "10:00")), send(p, k, at(6, "12:00"))]);
    expect(out.filter((o) => o.ok)).toHaveLength(1);
    expect(out.filter((o) => !o.ok).map((o) => !o.ok && o.code)).toEqual(["request_limit_coach"]);
    const [{ n }] = await db.sql<{ n: string }>(`select count(*)::text n from lesson_requests where player_id = $1 and status = 'pending'`, [p]);
    expect(n).toBe("1");
  });

  it("two players asked for the same hour: the coach accepts one; the other accept is refused in the coach's words; never two lessons", async () => {
    const k = await coach("Twin"); const p1 = await person("P1"); const p2 = await person("P2");
    expect((await send(p1, k, at(7, "18:00"))).ok).toBe(true);
    expect((await send(p2, k, at(7, "18:30"))).ok).toBe(true);
    const t = await readRequests(as(k.user));
    if (!t.available) throw new Error("not available");
    const [x, y] = t.toMe;
    const out = await Promise.all([decideRequest(x, true, null, as(k.user)), decideRequest(y, true, null, as(k.user))]);
    expect(out.filter((o) => o.ok)).toHaveLength(1);
    const refused = out.find((o) => !o.ok);
    expect(refused).toEqual({ ok: false, code: "lesson_overlap", text: REQUEST_WORDS.lesson_overlap });
    const [{ n }] = await db.sql<{ n: string }>(`select count(*)::text n from lessons a join lessons b on a.coach_id = b.coach_id and a.id < b.id
      and a.during && b.during where a.status <> 'cancelled' and b.status <> 'cancelled' and a.coach_id = $1`, [k.coach]);
    expect(n).toBe("0");
  });

  it("withdraw, then the coach's accept is refused (request_not_pending); a group offering is never requestable; the coach cannot request from themself", async () => {
    const k = await coach("W"); const p = await person("Wd");
    const s = await send(p, k, at(8, "09:00"));
    const t = await readRequests(as(k.user));
    expect(await withdrawRequest(s.ok ? s.value : "", as(p))).toEqual({ ok: true, value: null });
    expect(await decideRequest(t.available ? t.toMe[0] : { id: "", rev: 0 }, true, null, as(k.user))).toEqual({ ok: false, code: "request_not_pending", text: REQUEST_WORDS.request_not_pending });
    expect(await send(p, { coach: k.coach, offer: k.group }, at(8, "11:00"))).toEqual({ ok: false, code: "group_not_requestable", text: REQUEST_WORDS.group_not_requestable });
    expect((await send(k.user, k, at(8, "12:00"))).ok).toBe(false);
  });

  it("decline with one of the app's reasons: the player sees it", async () => {
    const k = await coach("D"); const p = await person("Dp");
    await send(p, k, at(9, "09:00"));
    const t = await readRequests(as(k.user));
    expect(await decideRequest(t.available ? t.toMe[0] : { id: "", rev: 0 }, false, "Fully booked", as(k.user))).toEqual({ ok: true, value: null });
    const m = await readRequests(as(p));
    expect(m.available && [m.mine[0].status, m.mine[0].decline_reason]).toEqual(["declined", "Fully booked"]);
  });

  it("CR-2: the app's starts come from coach_free_times: every offered start is accepted, a booked lesson's time is never offered, a day off offers nothing", async () => {
    const k = await coach("Opts");
    const looker = await person("Look");
    const read = async () => { const f = await readFreeTimes(k.coach, null, day(1), as(looker)); if (!f.available) throw new Error("no coach_free_times"); return f.free; };
    const before = freeStarts(await read(), 60);
    expect(before.length).toBeGreaterThan(5);
    const first = await send(await person("O1"), k, before[0]);
    const last = await send(await person("O2"), k, before[before.length - 1]);
    expect([first.ok, last.ok]).toEqual([true, true]);
    // the coach accepts the first: that hour is a lesson now, so the app no longer offers any start overlapping it
    const t = await readRequests(as(k.user));
    const firstReq = t.available ? t.toMe.find((r) => first.ok && r.id === first.value)! : null;
    expect((await decideRequest(firstReq!, true, null, as(k.user))).ok).toBe(true);
    const lessonStart = before[0].getTime();
    const after = freeStarts(await read(), 60).map((d) => d.getTime());
    expect(after.filter((x) => x > lessonStart - 3600e3 && x < lessonStart + 3600e3)).toEqual([]);
    // a day off for tomorrow (whole day): nothing is offered that day
    await db.sql(`insert into availability_exceptions (coach_id, date, available) values ($1, $2, false)`, [k.coach, day(1)]);
    const dayStart = clubLocalToUtc(day(1), "00:00", TZ).getTime(), dayEnd = clubLocalToUtc(day(2), "00:00", TZ).getTime();
    expect(freeStarts(await read(), 60).filter((d) => d.getTime() >= dayStart && d.getTime() < dayEnd)).toEqual([]);
  });

  it("another player and an unrelated coach read none of these requests", async () => {
    const stranger = await person("Stranger"); const other = await coach("Other");
    const s = await readRequests(as(stranger)); const o = await readRequests(as(other.user));
    expect(s.available && [s.mine.length, s.toMe.length]).toEqual([0, 0]);
    expect(o.available && [o.mine.length, o.toMe.length]).toEqual([0, 0]);
  });
});

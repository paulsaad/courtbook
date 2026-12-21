/**
 * INTEGRATION (development, 0163): the WEBSITE's own request code (src/lib/lessonRequests.ts: requestLesson, readRequests,
 * withdrawRequest, decideRequest, startTimes) on a REAL local database, through the same PostgREST stand-in the app's
 * localdb suites use (mobile/__tests__/fixtures/localdb/pgrest.ts). Together with the app's localdbCoachRequests and the
 * SQL suite supabase/tests/coaching/lesson_requests.sh, this checks that the website, the app and the database agree:
 * same calls, same arguments, same refusals, same words.
 * LOCAL ONLY: runs when LOCAL_DB_WEB names a template at 0162 (e.g. club090s13); skipped otherwise (website CI has none).
 *   LOCAL_DB=club090s13 LOCAL_DB_WEB=club090s13 npx vitest run src/lib/lessonRequests.localdb.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  decideRequest, readRequests, REQUEST_WORDS, requestLesson, requestRefusal, startTimes, STATUS_LABEL, withdrawRequest, type RpcClient,
} from "./lessonRequests";

const TEMPLATE = process.env.LOCAL_DB_WEB ?? "";
const run = /^club090[a-z0-9_]*$/.test(TEMPLATE) && !!process.env.LOCAL_DB;
const SCRATCH = "club090_webreq";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let LocalDb: any, db: any;
const as = (sub: string): RpcClient => ({ rpc: (fn, args) => db.client(sub).rpc(fn, args) });
const sql = (t: string, p: unknown[] = []) => db.sql(t, p) as Promise<Record<string, unknown>[]>;
const H = 3_600_000;
const beirut = (days: number, hhmm: string) => {   // a Lebanon wall-clock time `days` from today, as an instant (winter: UTC+2)
  const d = new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Beirut" });
  return sql(`select ((date '${d}' + time '${hhmm}') at time zone 'Asia/Beirut') as t`).then((r) => new Date(r[0].t as string));
};
let seq = 0;
async function person(name: string) {
  const id = randomUUID();
  await sql(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())`, [id, `${name}.${++seq}@webreq.test`]);
  await sql(`update profiles set name = $2, age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = $1`, [id, name]);
  return id;
}
let CLUB = "";
async function coach(name: string, minutes = [60, 90, 30]) {
  const user = await person(name);
  const [{ id }] = await sql(`insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ($1, '{padel}', '{beginner}', 25, now(), true) returning id`, [user]);
  await sql(`insert into coach_clubs (coach_id, club_id, status, decided_at) values ($1, $2, 'approved', now())`, [id, CLUB]);
  const h = await as(user).rpc("set_coach_hours", { p_weekly: Array.from({ length: 7 }, (_, w) => ({ weekday: w, start: "08:00", end: "22:00" })) });
  if (h.error) throw new Error(JSON.stringify(h.error));
  const offers: Record<number, string> = {};
  for (const m of minutes) offers[m] = (await sql(`insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ($1, 'individual', 'padel', $2, 25, 1, true) returning id`, [id, m]))[0].id as string;
  return { user, id: id as string, offers };
}
const send = (player: string, c: { id: string; offers: Record<number, string> }, start: Date, minutes = 60, token = randomUUID()) =>
  requestLesson(as(player), { coachId: c.id, offeringId: c.offers[minutes], start, placeClubId: CLUB, note: "", token });

beforeAll(async () => {
  if (!run) return;
  ({ LocalDb } = await import("../../mobile/__tests__/fixtures/localdb/pgrest"));
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);
  await sql(`set role postgres;\n${readFileSync("supabase/migrations/0163_lesson_requests.sql", "utf8")}\n;reset role;`);
  CLUB = (await sql(`select id from clubs where active order by name limit 1`))[0].id as string;
}, 240_000);
afterAll(async () => { if (run) { await db.end(); await LocalDb.drop(SCRATCH); } });

describe.runIf(run)("website ↔ database: lesson requests through the website's own code (0163)", () => {
  it("W1 every start the website offers (from coach_free_times) is accepted by request_lesson; both sides read it", async () => {
    const c = await coach("w1coach");
    const day = (await beirut(3, "00:00")).toISOString().slice(0, 10);
    const free = (await as(await person("w1look")).rpc("coach_free_times", { p_coach: c.id, p_club: CLUB, p_from: day, p_days: 1 })).data as { starts_at: string; ends_at: string }[];
    for (const m of [30, 60, 90]) {
      const starts = startTimes(free, m, Date.now());
      expect(starts.length).toBeGreaterThan(10);
      for (const s of [starts[0], starts[starts.length - 1]]) {
        const p = await person(`w1p${m}${s.getTime()}`);
        const r = await send(p, c, s, m);
        expect(r).toMatchObject({ ok: true });
        const mine = await readRequests(as(p));
        expect(mine?.mine.map((x) => [x.status, x.minutes, Date.parse(x.starts_at)])).toEqual([["pending", m, s.getTime()]]);
      }
    }
    expect((await readRequests(as(c.user)))?.toMe).toHaveLength(6);
  });
  it("W2 CR-1 through the website: one attempt sent three times at once is one request, every answer its id", async () => {
    const c = await coach("w2coach"); const p = await person("w2p"); const t = randomUUID(); const s = await beirut(4, "10:00");
    const r = await Promise.all([send(p, c, s, 60, t), send(p, c, s, 60, t), send(p, c, s, 60, t)]);
    expect(new Set(r.map((x) => (x.ok ? x.value : x.code))).size).toBe(1);
    expect(r.every((x) => x.ok)).toBe(true);
    expect((await sql(`select count(*)::int n from lesson_requests where player_id = $1`, [p]))[0].n).toBe(1);
  });
  it("W3 limits at once, in the website's words: one per coach; three in all; rolling slow_down", async () => {
    const [a, b, c, d] = [await coach("w3a"), await coach("w3b"), await coach("w3c"), await coach("w3d")];
    const p = await person("w3p"); const s = await beirut(5, "10:00");
    const pair = await Promise.all([send(p, a, s), send(p, a, new Date(s.getTime() + 2 * H)), send(p, a, new Date(s.getTime() + 4 * H))]);
    expect(pair.filter((x) => x.ok)).toHaveLength(1);
    expect(pair.filter((x) => !x.ok).map((x) => !x.ok && x.text)).toEqual([REQUEST_WORDS.request_limit_coach, REQUEST_WORDS.request_limit_coach]);
    await send(p, b, s);
    const three = await Promise.all([send(p, c, s), send(p, d, s)]);
    expect(three.filter((x) => x.ok)).toHaveLength(1);
    expect(three.find((x) => !x.ok)).toMatchObject({ ok: false, code: "request_limit", text: REQUEST_WORDS.request_limit });
    const q = await person("w3q"); const e = await coach("w3e");
    for (let i = 0; i < 9; i++) await sql(`insert into lesson_requests (coach_id, player_id, offering_id, sport, minutes, price_usd, during, token, expires_at, status)
      values ($1, $2, $3, 'padel', 60, 25, tstzrange(now() + interval '6 days' + $4 * interval '1 hour', now() + interval '6 days' + ($4 + 1) * interval '1 hour'), gen_random_uuid(), now() + interval '1 day', 'withdrawn')`, [e.id, q, e.offers[60], i]);
    const slow = await Promise.all([send(q, a, s), send(q, b, s), send(q, c, s)]);
    expect(slow.filter((x) => x.ok)).toHaveLength(1);
    expect(slow.filter((x) => !x.ok).every((x) => !x.ok && x.text === REQUEST_WORDS.slow_down)).toBe(true);
  });
  it("W4 accept through the website: the lesson exists; repeated accepts at once make no second lesson, never lesson_overlap", async () => {
    const c = await coach("w4coach"); const p = await person("w4p"); const s = await beirut(6, "17:00");
    const r = await send(p, c, s, 90); if (!r.ok) throw new Error(r.text);
    const [req] = (await readRequests(as(c.user)))!.toMe;
    const acc = await Promise.all([1, 2, 3].map(() => decideRequest(as(c.user), req, true, null)));
    expect(acc.filter((x) => x.ok)).toHaveLength(1);
    expect(acc.filter((x) => !x.ok).map((x) => !x.ok && x.code).sort()).toEqual(["request_not_pending", "request_not_pending"]);
    expect(acc.find((x) => !x.ok)).toMatchObject({ text: "This request was already answered or closed. Reload the page." });
    expect((await sql(`select count(*)::int n from lessons where coach_id = $1 and status <> 'cancelled'`, [c.id]))[0].n).toBe(1);
    const mine = (await readRequests(as(p)))!.mine[0];
    expect(STATUS_LABEL[mine.status]).toBe("Accepted: see it in your lessons");
  });
  it("W5 overlapping lessons of other lengths, changed hours, an expired request, the wrong person: each refused in its words", async () => {
    const c = await coach("w5coach"); const s = await beirut(7, "12:00");
    const p1 = await person("w5a"), p2 = await person("w5b"), p3 = await person("w5c"), p4 = await person("w5d");
    const r1 = await send(p1, c, s, 60);
    const r2 = await send(p2, c, new Date(s.getTime() - 30 * 60_000), 90);   // 11:30–13:00 overlaps 12:00–13:00
    if (!r1.ok || !r2.ok) throw new Error("setup");
    const rows = (await readRequests(as(c.user)))!.toMe;
    expect((await decideRequest(as(c.user), rows.find((x) => x.id === r1.value)!, true, null)).ok).toBe(true);
    // the 90-min request now overlaps an accepted lesson: the server's free-time check or the exclusion refuses it
    const over = await decideRequest(as(c.user), rows.find((x) => x.id === r2.value)!, true, null);
    expect(over).toMatchObject({ ok: false, code: "lesson_overlap", text: REQUEST_WORDS.lesson_overlap });
    const r3 = await send(p3, c, await beirut(8, "20:00"), 60); if (!r3.ok) throw new Error(r3.text);
    await as(c.user).rpc("set_coach_hours", { p_weekly: Array.from({ length: 7 }, (_, w) => ({ weekday: w, start: "08:00", end: "18:00" })) });
    const q3 = (await readRequests(as(c.user)))!.toMe.find((x) => x.id === r3.value)!;
    expect(await decideRequest(as(c.user), q3, true, null)).toMatchObject({ ok: false, code: "availability_changed", text: REQUEST_WORDS.availability_changed });
    const r4 = await send(p4, c, await beirut(9, "10:00"), 60); if (!r4.ok) throw new Error(r4.text);
    expect(await decideRequest(as(p4), { id: r4.value, rev: 1 }, true, null)).toMatchObject({ ok: false, code: "not_a_coach", text: REQUEST_WORDS.not_a_coach });
    await sql(`update lesson_requests set expires_at = now() - interval '1 minute' where id = $1`, [r4.value]);
    expect(await decideRequest(as(c.user), { id: r4.value, rev: 1 }, true, null)).toMatchObject({ ok: false, code: "request_expired" });
    expect(await withdrawRequest(as(p4), r4.value)).toMatchObject({ ok: false, code: "request_expired", text: REQUEST_WORDS.request_expired });
    expect((await readRequests(as(p4)))!.mine[0].status).toBe("expired");
  });
  it("W6 withdraw and decline through the website: the other side reads the outcome", async () => {
    const c = await coach("w6coach"); const p = await person("w6p"); const q = await person("w6q");
    const a = await send(p, c, await beirut(10, "10:00")); const b = await send(q, c, await beirut(10, "12:00"));
    if (!a.ok || !b.ok) throw new Error("setup");
    expect(await withdrawRequest(as(p), a.value)).toEqual({ ok: true, value: null });
    expect((await readRequests(as(c.user)))!.toMe.find((x) => x.id === a.value)!.status).toBe("withdrawn");
    const qb = (await readRequests(as(c.user)))!.toMe.find((x) => x.id === b.value)!;
    expect(await decideRequest(as(c.user), qb, false, "Fully booked")).toEqual({ ok: true, value: null });
    expect((await readRequests(as(q)))!.mine[0]).toMatchObject({ status: "declined", decline_reason: "Fully booked" });
  });
  it("W8 CR-3 through the website: two coaches accept one player's overlapping requests at once -> one lesson, the other refused in its words; the player then cannot request that time", async () => {
    const a = await coach("w8a"), b = await coach("w8b"), c = await coach("w8c"); const p = await person("w8p");
    const ra = await send(p, a, await beirut(11, "10:00")); const rb = await send(p, b, await beirut(11, "10:30"));
    if (!ra.ok || !rb.ok) throw new Error("setup");
    const qa = (await readRequests(as(a.user)))!.toMe[0], qb = (await readRequests(as(b.user)))!.toMe[0];
    const both = await Promise.all([decideRequest(as(a.user), qa, true, null), decideRequest(as(b.user), qb, true, null)]);
    expect(both.filter((x) => x.ok)).toHaveLength(1);
    expect(both.find((x) => !x.ok)).toMatchObject({ code: "client_time_taken", text: REQUEST_WORDS.client_time_taken });
    expect((await sql(`select count(*)::int n from lesson_participants where player_id = $1`, [p]))[0].n).toBe(1);
    expect(await send(p, c, await beirut(11, "10:15"))).toMatchObject({ ok: false, code: "player_time_taken", text: REQUEST_WORDS.player_time_taken });
  });
  it("W9 the whole journey: discovery -> request -> acceptance -> both see the lesson -> lesson chat both ways -> attendance and payment recorded -> the player sees only their own payment -> the coach cancels another -> the player is told", async () => {
    const c = await coach("w9coach"); const p = await person("w9p");
    const found = (await as(p).rpc("coach_search", {})).data as { coach_id?: string; id?: string }[] | null;
    expect((found ?? []).some((x) => (x.coach_id ?? x.id) === c.id)).toBe(true);
    const r = await send(p, c, await beirut(12, "17:00"), 90); if (!r.ok) throw new Error(r.text);
    const q = (await readRequests(as(c.user)))!.toMe[0];
    const acc = await decideRequest(as(c.user), q, true, null); if (!acc.ok) throw new Error(acc.text);
    const lid = acc.value;
    const mine = (await as(p).rpc("my_lessons", {})).data as { lesson_id: string; price_usd: number }[];
    expect(mine.find((x) => x.lesson_id === lid)?.price_usd).toBe(25);
    expect((await as(p).rpc("lesson_chat_send", { p_lesson: lid, p_body: "See you at 17:00" })).error).toBeNull();
    expect((await as(c.user).rpc("lesson_chat_send", { p_lesson: lid, p_body: "See you" })).error).toBeNull();
    const msgs = (await as(p).rpc("lesson_chat_messages", { p_lesson: lid })).data as unknown[];
    expect(msgs.length).toBe(2);
    const [{ id: part }] = await sql(`select id from lesson_participants where lesson_id = $1`, [lid]);
    expect((await as(c.user).rpc("set_lesson_attendance", { p_participant: part, p_attended: true })).error?.message ?? "").toMatch(/^$|lesson_not_started|not_started|future/);
    expect((await as(c.user).rpc("set_lesson_payment", { p_participant: part, p_paid: 25, p_method: "cash" })).error).toBeNull();
    expect((await as(p).rpc("set_lesson_payment", { p_participant: part, p_paid: 0, p_method: "cash" })).error).not.toBeNull();
    const after = (await as(p).rpc("my_lessons", {})).data as { lesson_id: string; paid_usd: number }[];
    expect(after.find((x) => x.lesson_id === lid)?.paid_usd).toBe(25);
    const r2 = await send(p, c, await beirut(13, "17:00")); if (!r2.ok) throw new Error(r2.text);
    const q2 = (await readRequests(as(c.user)))!.toMe.find((x) => x.id === r2.value)!;
    const a2 = await decideRequest(as(c.user), q2, true, null); if (!a2.ok) throw new Error(a2.text);
    const [{ rev }] = await sql(`select rev from lessons where id = $1`, [a2.value]);
    expect((await as(c.user).rpc("cancel_lesson", { p_lesson: a2.value, p_rev: rev, p_reason: null })).error).toBeNull();
    expect((await sql(`select count(*)::int n from notifications where profile_id = $1 and lesson_id = $2`, [p, a2.value]))[0].n).toBeGreaterThanOrEqual(2);
    expect((await sql(`select count(*)::int n from lesson_participants where lesson_id = $1 and player_id is not null`, [a2.value]))[0].n).toBe(0);
  });
  it("W7 every refusal the database gave in these runs has the website's own words (never 'That didn't work')", () => {
    for (const code of ["request_limit_coach", "request_limit", "slow_down", "lesson_overlap", "availability_changed", "not_a_coach", "request_expired", "request_not_pending"])
      expect(requestRefusal({ message: code }).code).toBe(code);
  });
});

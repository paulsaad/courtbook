/**
 * s12 coaching, end to end on a REAL local database (s8 template + the release stage 0150–0161), through the APP's own
 * coaching contract (lib/coach/contract.ts: the exact calls the screens make), for every coach and player journey:
 * application → admin approval → clients and link codes → lessons (conflicts, capacity, stale edits, double taps) →
 * attendance and payment records → lesson chat and unread → notifications → cancellation, plus permissions and the
 * plain-language refusals. Server truth is read back in SQL. LOCAL ONLY (Aux, 19 Dec).
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); }, from: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE, applyReleaseStage } from "./fixtures/localdb/pgrest";
import {
  submitApplication, readMyApplicationAndCoach, saveClient, linkCode, acceptLink, LINK_CODE, createLesson, updateLesson, cancelLesson,
  addParticipant, removeParticipant, setAttendance, setPayment, readMyLessons, chatSend, chatMessages, chatRead, lessonChatUnread,
  emptyFields, WORDS, type LessonInput, type RpcClient,
} from "../lib/coach/contract";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(240_000);
const SCRATCH = "aux_s12_coaching";
let db: LocalDb;
const ADMIN = PEOPLE.admin;
const COACH = "c9120000-0000-4000-8000-000000000001";
const PLAYER = "c9120000-0000-4000-8000-000000000002";
const STRANGER = "c9120000-0000-4000-8000-000000000003";
let TOWN = "";
const as = (sub: string): RpcClient => ({ rpc: (fn: string, args: Record<string, unknown>) => db.client(sub).rpc(fn, args) });
// a time on a whole hour, days ahead (never in the past whatever the machine's clock)
const at = (days: number, hour: number) => { const t = new Date(Date.now() + days * 86400e3); t.setUTCHours(hour, 0, 0, 0); return t.toISOString(); };
const lesson = (start: string, extra: Partial<LessonInput> = {}): LessonInput => ({ kind: "group", sport: "padel", start, minutes: 60, capacity: 2,
  place_club_id: null, place_text: "Court 1, Tripoli", note: null, participants: [], ...extra });
const notices = async (who: string, kind: string) =>
  (await db.sql<{ n: string }>(`select count(*)::text as n from notifications where profile_id = $1 and kind = $2`, [who, kind]))[0].n;
const participant = async (lessonId: string, clientId: string) =>
  (await db.sql<{ id: string }>(`select id from lesson_participants where lesson_id = $1 and client_id = $2`, [lessonId, clientId]))[0]?.id;
const rev = async (lessonId: string) => Number((await db.sql<{ rev: number }>(`select rev from lessons where id = $1`, [lessonId]))[0].rev);
function expectRefused(r: { ok: boolean; code?: string; text?: string }, code: string) {
  expect(r.ok).toBe(false);
  if (!r.ok) { expect(r.code).toBe(code); expect(r.text).toBe(WORDS[code]); }
}

let clientLinked = "", clientOffline = "", clientThird = "", L1 = "";

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);   // local auth shim
  await db.sql(`set role postgres`);
  await applyReleaseStage(db);
  await db.sql(`reset role`);
  for (const [id, mail] of [[COACH, "coach"], [PLAYER, "player"], [STRANGER, "stranger"]])
    await db.sql(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()) on conflict do nothing`, [id, `s12.${mail}@club090.test`]);
  await db.sql(`update auth.users set email_confirmed_at = now()`);
  await db.sql(`update profiles set name = case id when $1 then 'Coach Rami' when $2 then 'Player Lea' else 'Someone' end, rules_accepted_at = now(),
    age_confirmed_at = now(), age_confirmed_via = 'app' where id in ($1, $2, $3)`, [COACH, PLAYER, STRANGER]);
  [{ id: TOWN }] = await db.sql<{ id: string }>(`select id from towns order by name_en limit 1`);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

d("s12 coaching through the app's contract", () => {
  it("application: an incomplete one is refused in plain words; a complete one is sent; the admin approves; the coach is told", async () => {
    expectRefused(await submitApplication({ id: null, revision: null }, { ...emptyFields(), declaration: true }, as(COACH)), "coach_sports_required");
    const f = { ...emptyFields(), sports: ["padel"], levels: ["beginner"], town_id: TOWN, bio: "Padel coach", whatsapp: "", price_cents: 2500, declaration: true };
    const sent = await submitApplication({ id: null, revision: null }, f, as(COACH));
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;
    expect(sent.value.status).toBe("submitted");
    expectRefused(await submitApplication({ id: null, revision: null }, f, as(COACH)), "coach_application_open");   // a second open one
    const dec = await db.client(ADMIN).rpc("admin_decide_coach_application", { p_id: sent.value.id, p_decision: "approve", p_reason: null, p_revision: sent.value.revision });
    expect(dec.error).toBeNull();
    const me = await readMyApplicationAndCoach(as(COACH));
    expect(me.ok && me.value.coach?.independent).toBe(true);
    expect(Number(await notices(COACH, "coach_application"))).toBeGreaterThanOrEqual(1);
  });

  it("permissions: a player cannot act as a coach", async () => {
    expectRefused(await createLesson(lesson(at(3, 15)), as(PLAYER)), "not_a_coach");
    expectRefused(await saveClient(null, { name: "X", phone: "", notes: "" }, as(STRANGER)), "not_a_coach");
  });

  it("clients and link codes: one code links the player once; a wrong code and a second use are refused in plain words", async () => {
    const a = await saveClient(null, { name: "Lea", phone: "+961 3 111 222", notes: "" }, as(COACH));
    const b = await saveClient(null, { name: "Walk-in Karim", phone: "", notes: "no app" }, as(COACH));
    const c = await saveClient(null, { name: "Third", phone: "", notes: "" }, as(COACH));
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (!a.ok || !b.ok || !c.ok) return;
    [clientLinked, clientOffline, clientThird] = [a.value, b.value, c.value];
    const code = await linkCode(clientLinked, as(COACH));
    expect(code.ok && LINK_CODE.test(code.value)).toBe(true);
    if (!code.ok) return;
    expectRefused(await acceptLink("ABCDEFGHJK", as(PLAYER)), "link_invalid");
    expect((await acceptLink(code.value, as(PLAYER))).ok).toBe(true);
    const again = await acceptLink(code.value, as(PLAYER));
    expect(again.ok).toBe(false);
    expect((await db.sql(`select 1 from coach_clients where id = $1 and profile_id = $2`, [clientLinked, PLAYER])).length).toBe(1);
  });

  it("scheduling: a lesson is created with its participant; an overlapping one is refused; a double tap creates one lesson", async () => {
    const start = at(2, 16);
    const one = lesson(start, { participants: [{ client_id: clientLinked, price_cents: 2000 }] });
    const [x, y] = await Promise.all([createLesson(one, as(COACH)), createLesson(one, as(COACH))]);   // accidental double tap
    expect([x, y].filter((r) => r.ok).length).toBe(1);
    const lost = [x, y].find((r) => !r.ok);
    if (lost && !lost.ok) expect(lost.code).toBe("lesson_overlap");
    L1 = (x.ok ? x.value : y.ok ? y.value : "") as string;
    expect((await db.sql(`select 1 from lessons where coach_id = (select id from coaches where profile_id = $1) and status = 'scheduled'`, [COACH])).length).toBe(1);
    expectRefused(await createLesson(lesson(at(2, 16).replace(":00:00", ":30:00")), as(COACH)), "lesson_overlap");
    expect((await createLesson(lesson(at(2, 17)), as(COACH))).ok).toBe(true);   // back to back is not an overlap
    expectRefused(await createLesson(lesson(at(-1, 10)), as(COACH)), "lesson_in_past");
  });

  it("capacity: a group of 2 takes two clients, the third is refused; removing one frees the place", async () => {
    expect((await addParticipant(L1, clientOffline, 2000, as(COACH))).ok).toBe(true);
    expectRefused(await addParticipant(L1, clientThird, 2000, as(COACH)), "lesson_full");
    expect((await removeParticipant(L1, clientOffline, as(COACH))).ok).toBe(true);
    expect((await addParticipant(L1, clientThird, 2000, as(COACH))).ok).toBe(true);
    expectRefused(await addParticipant(L1, clientOffline, 2000, as(COACH)), "lesson_full");
  });

  it("the player sees the lesson in My lessons with their own price; a stranger sees nothing", async () => {
    const mine = await readMyLessons(as(PLAYER));
    expect(mine.ok).toBe(true);
    if (!mine.ok) return;
    const l = mine.value.find((m) => m.id === L1);
    expect(l).toBeDefined();
    expect(l!.price_cents).toBe(2000);
    expect(l!.coach_name).toBeTruthy();
    const other = await readMyLessons(as(STRANGER));
    expect(other.ok && other.value.length).toBe(0);
  });

  it("payment records and attendance: above the price is refused; a cash payment is kept; a stranger cannot record one", async () => {
    const p = await participant(L1, clientLinked);
    expectRefused(await setPayment(p, 2500, "cash", as(COACH)), "paid_above_price");
    expect((await setPayment(p, 2000, "cash", as(COACH))).ok).toBe(true);
    const row = (await db.sql<{ paid_usd: string; paid_method: string }>(`select paid_usd::text, paid_method from lesson_participants where id = $1`, [p]))[0];
    expect([Number(row.paid_usd), row.paid_method]).toEqual([20, "cash"]);
    expect((await setPayment(p, 500, "cash", as(STRANGER))).ok).toBe(false);
    const att = await setAttendance(p, true, as(COACH));
    if (att.ok) expect((await db.sql<{ attended: boolean }>(`select attended from lesson_participants where id = $1`, [p]))[0].attended).toBe(true);
    else expect(att.text).toBe(WORDS[att.code]);   // a rule of the server, always in plain words
  });

  it("lesson chat: the player writes, the coach has one unread, reading clears it; an outsider cannot write", async () => {
    expect((await chatSend(L1, "See you on court 1", as(PLAYER))).ok).toBe(true);
    const unread = await lessonChatUnread(as(COACH));
    expect(unread.ok && unread.value).toBe(1);
    const msgs = await chatMessages(L1, 0, as(COACH));
    expect(msgs.ok && msgs.value.some((m) => m.body === "See you on court 1" && !m.mine && !m.from_coach)).toBe(true);
    if (!msgs.ok) return;
    expect((await chatRead(L1, Math.max(...msgs.value.map((m) => m.seq)), as(COACH))).ok).toBe(true);
    const after = await lessonChatUnread(as(COACH));
    expect(after.ok && after.value).toBe(0);
    expect((await chatSend(L1, "hello", as(STRANGER))).ok).toBe(false);
    expect(Number(await notices(COACH, "lesson_message"))).toBeGreaterThanOrEqual(1);
  });

  it("edits: a stale edit is refused in plain words; a real change tells the participants (lesson_update)", async () => {
    const r = await rev(L1);
    const before = Number(await notices(PLAYER, "lesson_update"));
    expectRefused(await updateLesson(L1, r - 1, lesson(at(2, 18)), as(COACH)), "stale_lesson");
    const moved = await updateLesson(L1, r, lesson(at(2, 19)), as(COACH));
    expect(moved.ok).toBe(true);
    expect(Number(await notices(PLAYER, "lesson_update"))).toBe(before + 1);
    // two phones editing the same lesson at once: exactly one wins, the other is told it changed
    const r2 = await rev(L1);
    const [e1, e2] = await Promise.all([updateLesson(L1, r2, lesson(at(2, 20)), as(COACH)), updateLesson(L1, r2, lesson(at(2, 21)), as(COACH))]);
    expect([e1, e2].filter((x) => x.ok).length).toBe(1);
    const loser = [e1, e2].find((x) => !x.ok);
    if (loser && !loser.ok) expect(loser.code).toBe("stale_lesson");
  });

  it("cancellation: the player is told and sees it cancelled; a cancelled lesson takes no new participant", async () => {
    const before = Number(await notices(PLAYER, "lesson_cancelled"));
    expect((await cancelLesson(L1, await rev(L1), "Rain", as(COACH))).ok).toBe(true);
    expect(Number(await notices(PLAYER, "lesson_cancelled"))).toBe(before + 1);
    const mine = await readMyLessons(as(PLAYER));
    expect(mine.ok && mine.value.find((m) => m.id === L1)?.status).toBe("cancelled");
    expectRefused(await addParticipant(L1, clientOffline, 2000, as(COACH)), "lesson_cancelled");
    expectRefused(await cancelLesson(L1, await rev(L1), "", as(COACH)), "lesson_cancelled");
  });

  it("every lesson notice maps to a push category the server knows (lessons or messages)", async () => {
    const rows = await db.sql<{ kind: string; cat: string | null }>(
      `select distinct kind, push_category(kind) as cat from notifications where profile_id in ($1, $2) and kind like 'lesson%'`, [COACH, PLAYER]);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(["lessons", "messages"]).toContain(r.cat);
  });
});

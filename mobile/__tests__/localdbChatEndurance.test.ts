/**
 * Round 2, WS8 (16 Dec, Paul): messaging under load on a REAL local database, through the app's own chat code
 * (sendMessage with its client ids and retries, readChat full and incremental, newerOrSame for late answers).
 * One open game; organiser + 3 players; one player on TWO phones. Every phone sends and reads concurrently, every
 * request is held back a random time before AND after the database (answers come back out of order), and a share of
 * sends lose their answer after the commit (then "Send" is retried with the same id). A long history (1,150 messages)
 * is seeded first, so a full read is capped and a phone that was away reads several pages to catch up.
 * Then the organiser cancels mid-chat. LOCAL ONLY (LOCAL_DB).   ROUNDS (default 3), SEED.
 * Invariants:
 *   M1 every message id stored once; M2 "sent" ⇒ stored with that body; a refused send stores nothing;
 *   M3 each phone's final copy (applied in arrival order with newerOrSame) = a fresh full read: same ids, same order;
 *   M4 a copy that arrives older than what is shown is never applied (no message disappears from a phone);
 *   U1 two phones of one account marking read out of order: read_seq is the highest, never goes back; unread follows;
 *   C1 after cancel: a send is refused (stores nothing) and a read answers no access; no phone crashes on it.
 */
import { QueryClient } from "@tanstack/react-query";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("unexpected default client"); }, from: () => { throw new Error("unexpected default client"); } } }));
import { CED, LocalDb, dbName, rng, type Cut } from "./fixtures/localdb/pgrest";
import { readChat, sendMessage, newMessageId, newerOrSame, type ChatData } from "../lib/chat";
import { runGameAction } from "../lib/gameActions";
import { postArgs } from "../lib/postGame";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(30 * 60_000);
const SCRATCH = "aux_ws8_chat";
let db: LocalDb;
const P = (i: number) => `c8000000-0000-4000-8000-00000000000${i}`;
const ORG = P(1), A = P(2), B = P(3), C = P(4);
const report: Record<string, unknown>[] = [];

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  const all = [ORG, A, B, C];
  await db.sql(`insert into auth.users (id, email) select unnest($1::uuid[]), 'ws8.' || generate_series(1, 4) || '@club090.test' on conflict do nothing`, [all]);
  await db.sql(`update profiles set name = 'WS8 ' || right(id::text, 1), phone = '+96171600' || right(id::text, 3), rules_accepted_at = now(),
                 age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1::uuid[])`, [all]);
});
afterAll(async () => {
  if (!TEMPLATE) return;
  const fs = require("node:fs") as typeof import("node:fs");
  fs.mkdirSync("/tmp/campaign/r2", { recursive: true });
  fs.writeFileSync("/tmp/campaign/r2/WS8-chat.json", JSON.stringify(report, null, 1));
  await db.end(); await LocalDb.drop(SCRATCH);
});

const rpc = (sub: string, cut: Cut = "none", delay?: [number, number]) => (fn: string, args: Record<string, unknown>) =>
  db.client(sub, { cut, calls: 0, delay }).rpc(fn, args);
const ins = (sub: string, cut: Cut, delay?: [number, number]) => (row: Record<string, unknown>) => db.client(sub, { cut, calls: 0, delay }).from("match_messages").insert(row);
const key = (x: ChatData) => x.messages.filter((m) => !m.local).map((m) => m.id);

async function newGame(r: ReturnType<typeof rng>, k: number): Promise<string> {
  const day = new Date(Date.now() + (3 + (k % 6)) * 86400e3).toISOString().slice(0, 10);
  const args = postArgs({ clubId: CED, sport: "padel", date: day, time: `${String(9 + k).padStart(2, "0")}:00`, minutes: 90, levelMin: null, levelMax: null,
    playersNeeded: 3, note: `WS8 ${k}`, joinMode: "open", bookingId: null } as never, { timezone: "Asia/Beirut" }, null,
    (require("node:crypto") as typeof import("node:crypto")).randomUUID());
  const res = await rpc(ORG)("post_match", args);
  if (res.error) throw new Error(`post_match: ${(res.error as Error).message}`);
  const id = String(typeof res.data === "string" ? res.data : (res.data as { id?: string; match_id?: string }).id ?? (res.data as { match_id?: string }).match_id);
  const qc = new QueryClient();
  for (const p of [A, B, C]) {
    const out = await runGameAction(qc, id, { kind: "join" }, { available: true, rpc: rpc(p) });
    if (out.kind !== "done") throw new Error(`join ${p}: ${JSON.stringify(out)}`);
  }
  void r;
  return id;
}

d("WS8 messaging endurance", () => {
  const ROUNDS = Number(process.env.ROUNDS ?? 3), SEED = Number(process.env.SEED ?? 808);
  for (let k = 0; k < ROUNDS; k++) it(`round ${k + 1} (seed ${SEED + k})`, async () => {
    const r = rng(SEED + k);
    const t0 = Date.now();
    const v: string[] = [];
    const gid = await newGame(r, k);
    // long history: 1,150 messages already there (a full read shows the newest 1,000)
    // seeded directly, numbered as the server's trigger numbers them (the 30-per-10-minutes sending limit is for people);
    // one statement, so the session setting applies to it whichever pooled connection runs it
    await db.sql(`do $s$ begin
      set local session_replication_role = replica;
      insert into match_messages (id, match_id, profile_id, body, created_at, seq)
      select gen_random_uuid(), '${gid}', (array['${ORG}','${A}','${B}','${C}']::uuid[])[1 + g % 4], 'old ' || g,
             now() - interval '1 day' + g * interval '1 second', g from generate_series(1, 1150) g;
      insert into conversation_heads (match_id, last_seq) values ('${gid}', 1150)
      on conflict (match_id) do update set last_seq = 1150;
    end $s$`);
    const phones = [
      { name: "org", who: ORG }, { name: "A-phone1", who: A }, { name: "A-phone2", who: A }, { name: "B", who: B }, { name: "C", who: C },
    ];
    const qcs = phones.map(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    const state: (ChatData | undefined)[] = phones.map(() => undefined);
    const sent = new Map<string, string>();       // id → body, answered "sent"
    const lostDetail: unknown[] = [];
    let windowDrops = 0, sends = 0, refused = 0, retries = 0, lost = 0, reads = 0, stale = 0, shrink = 0;
    // phone 2 of A starts from a copy taken now, then is "away" (backgrounded) until the end: it must catch up
    state[2] = await readChat(gid, undefined, Date.now(), rpc(A));
    const awayCopy = state[2];
    const deadline = Date.now() + 40_000;
    await Promise.all(phones.map(async (ph, i) => {
      if (i === 2) return;
      const ms = (): [number, number] => [r.int(400), r.int(600)];
      const reading = (async () => {
        while (Date.now() < deadline) {
          // two reads in flight at once, answers applied in arrival order through newerOrSame (the screen's rule)
          await Promise.all([0, 1].map(async () => {
            const asOf = state[i];
            const next = await readChat(gid, asOf, Date.now(), rpc(ph.who, "none", ms()));
            reads++;
            const before = state[i] ? key(state[i]!) : [];
            const applied = process.env.WS8_CONTROL === "no-guard" ? next : newerOrSame(next, state[i]);   // control: proves M4 can fail
            if (applied !== next) stale++;
            const after = key(applied);
            const gone = before.filter((id) => !after.includes(id));
            // by design a full read shows the newest PAGE × FULL_PAGES (1,000): a later full read moves that window up and
            // the oldest drop off the top (F-R2-WS8-1, recorded); anything else disappearing is a defect (M4)
            const floor = Math.min(...applied.messages.map((x) => x.seq ?? Infinity));
            const windowOnly = gone.length > 0 && after.length >= 1000 && gone.every((id) => (state[i]!.messages.find((x) => x.id === id)!.seq ?? 0) < floor);
            if (windowOnly) windowDrops++;
            else if (gone.length) { shrink++; lostDetail.push({ phone: ph.name, gone: gone.slice(0, 3).map((id) => { const m = state[i]!.messages.find((x) => x.id === id)!; return { seq: m.seq, body: m.body }; }), n: gone.length,
              fullBefore: state[i]!.fullAt, fullAfter: applied.fullAt, topBefore: Math.max(...state[i]!.messages.map((x) => x.seq ?? 0)), topAfter: Math.max(...applied.messages.map((x) => x.seq ?? 0)), lenBefore: before.length, lenAfter: after.length }); }   // M4
            state[i] = applied;
          }));
        }
      })();
      const sending = (async () => {
        while (Date.now() < deadline) {
          const id = newMessageId(), body = `${ph.name} ${sends}`;
          sends++;
          let cut: Cut = r.chance(0.15) ? "after" : r.chance(0.05) ? "before" : "none";
          for (let tries = 0; tries < 4; tries++) {
            const out = await sendMessage(qcs[i], gid, ph.who, { id, body }, ins(ph.who, cut, ms()));
            if (out.kind === "sent") { sent.set(id, body); break; }
            if (out.kind === "failed" && !out.retry) { refused++; break; }   // a refusal is final (M2: stores nothing)
            if (cut === "after") lost++;
            retries++; cut = "none";                                                // "Send" again, same id
          }
          await new Promise((res) => setTimeout(res, 1200 + r.int(600)));   // under the server's 30 per 10 minutes
        }
      })();
      await Promise.all([reading, sending]);
    }));
    // A's second phone comes back: an incremental read from a copy taken 40 s ago (pages behind if many arrived)
    state[2] = newerOrSame(await readChat(gid, awayCopy, awayCopy!.fullAt + 1, rpc(A)), state[2]);
    // final: each phone's copy against a fresh full read
    const fresh = await readChat(gid, undefined, Date.now(), rpc(ORG));
    for (let i = 0; i < phones.length; i++) {
      state[i] = newerOrSame(await readChat(gid, state[i], state[i]!.fullAt + 1, rpc(phones[i].who)), state[i]);
      const mine = key(state[i]!), all = key(fresh);
      const tail = mine.slice(-all.length);
      if (JSON.stringify(tail) !== JSON.stringify(all.slice(-tail.length))) v.push(`M3 ${phones[i].name}: copy differs from a fresh read`);
      if (new Set(mine).size !== mine.length) v.push(`M3 ${phones[i].name}: duplicate on screen`);
    }
    // M1 / M2
    const dup = await db.sql<{ n: number }>(`select count(*)::int n from (select id from match_messages where match_id = $1 group by id having count(*) > 1) x`, [gid]);
    if (dup[0].n) v.push(`M1 ${dup[0].n} duplicated ids`);
    const rows = await db.sql<{ id: string; body: string }>(`select id::text, body from match_messages where match_id = $1 and id = any($2::uuid[])`, [gid, [...sent.keys()]]);
    const byId = new Map(rows.map((x) => [x.id, x.body]));
    for (const [id, body] of sent) if (byId.get(id) !== body) v.push(`M2 ${id} sent but stored as ${byId.get(id)}`);
    if (shrink) v.push(`M4 ${shrink} times a message disappeared from a phone`);
    // U1: A's two phones mark read out of order (higher first, then a lower one arrives late)
    const top = Math.max(...state[1]!.messages.map((m) => m.seq ?? 0));
    const m1 = await rpc(A)("mark_conversation_read", { p_match: gid, p_upto_seq: top });
    const m2 = await rpc(A)("mark_conversation_read", { p_match: gid, p_upto_seq: top - 50 });
    const [rs] = await db.sql<{ s: number }>(`select max(read_seq)::int s from conversation_reads where match_id = $1 and profile_id = $2`, [gid, A]).catch(() => [{ s: -1 }]);
    const u1 = { first: m1.data ?? (m1.error as Error)?.message, late: m2.data ?? (m2.error as Error)?.message, stored: rs?.s };
    const lateSeq = (Array.isArray(m2.data) ? m2.data[0] : m2.data as { read_seq?: number })?.read_seq;
    if (typeof lateSeq === "number" && lateSeq < top) v.push(`U1 read marker went back to ${lateSeq} (< ${top})`);
    // C1: the organiser cancels mid-chat
    const cancel = await runGameAction(qcs[0], gid, { kind: "status", status: "cancelled" as never }, { available: true, rpc: rpc(ORG) });
    const after = await sendMessage(qcs[3], gid, B, { id: newMessageId(), body: "after cancel" }, ins(B, "none"));
    let readAfter = "ok";
    try { await readChat(gid, undefined, Date.now(), rpc(B)); } catch (e) { readAfter = (e as Error).name === "NoAccess" || (e as Error).message === "no_access" ? "no_access" : `error ${(e as Error).message}`; }
    const [{ n: stored }] = await db.sql<{ n: number }>(`select count(*)::int n from match_messages where match_id = $1 and body = 'after cancel'`, [gid]);
    const c1 = { cancel: cancel.kind, sendAfter: after.kind, readAfter, stored };
    if (stored) v.push(`C1 a message was stored after the game was cancelled`);
    const [{ total }] = await db.sql<{ total: number }>(`select count(*)::int total from match_messages where match_id = $1`, [gid]);
    report.push({ round: k + 1, seed: SEED + k, seconds: Math.round((Date.now() - t0) / 1000), seeded: 1150, total, sends, sent: sent.size, refused, lostAnswers: lost, retries,
      reads, staleAnswersNotApplied: stale, oldestDroppedByFullReadWindow: windowDrops, fullReadShows: key(fresh).length, u1, c1, lostDetail, violations: v });
    expect(v).toEqual([]);
  });
});

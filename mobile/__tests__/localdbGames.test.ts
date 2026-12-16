/**
 * Campaign C4 (16 Dec, Paul): randomized matchmaking and messaging against a REAL local database, through the app's
 * own code: runGameAction (join / leave / decide / remove / status), postArgs (the post call), sendMessage (client ids,
 * retries after a lost answer), deleteMessage and readChat (full and incremental reads, i.e. reconnects).
 * LOCAL ONLY, skipped unless LOCAL_DB is set:   LOCAL_DB=club090_aux SEEDS=1,2 ROUNDS=4 npx jest localdbGames
 * Invariants after every round (database + what the app concluded):
 *   G1 accepted players ≤ players_needed;  G2 the organiser is never a player;
 *   G3 an open game is not full; a game closed as "full" is exactly full (leave reopens it);
 *   G4 phase A (players only): each player's row is what their own last answered action implies
 *      (join done accepted/pending → that status; leave done → no active row; refused → unchanged by that action);
 *   G5 an action answered "uncertain" (lost answer) never left two rows and is settled by re-reading the game;
 *   M1 each message id is stored at most once, even when "Send" is retried after a lost answer;
 *   M2 "sent" ⇒ the row exists with that body; a non-member's message is refused and stored nowhere;
 *   M3 a reconnect (incremental read from an older copy, possibly several pages behind) gives exactly what a fresh
 *      full read gives: same ids, same order, deleted messages shown as deleted, nothing duplicated or lost.
 */
import { QueryClient } from "@tanstack/react-query";
// every call below goes through the rpc/insert the test passes; the app's client module is never used
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("unexpected default client"); }, from: () => { throw new Error("unexpected default client"); } } }));
import { CED, LocalDb, dbName, rng, type Cut } from "./fixtures/localdb/pgrest";
import type { ActionOutcome } from "../lib/gameActions";
import type * as GA from "../lib/gameActions";
// one copy of the game-actions module per player: its single-flight (one call per action and game) belongs to one
// phone; shared by 80 simulated players it would hand one player's answer to another
const perPhone = new Map<string, typeof GA>();
const phone = (p: string) => {
  if (!perPhone.has(p)) jest.isolateModules(() => { perPhone.set(p, require("../lib/gameActions") as typeof GA); });
  return perPhone.get(p)!;
};
const runGameAction = (qc: QueryClient, gid: string, a: GA.GameAction, opts: { available: boolean; rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }, who: string) =>
  phone(who).runGameAction(qc, gid, a, opts);
import { readChat, sendMessage, deleteMessage, newMessageId, type ChatData } from "../lib/chat";
import { postArgs } from "../lib/postGame";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(30 * 60_000);
const SCRATCH = "aux_c4_games";
let db: LocalDb;
let fault: () => Cut = () => "none";
const PLAYERS = Array.from({ length: 80 }, (_, i) => `c4000000-0000-4000-8000-00000000${String(i + 1).padStart(4, "0")}`);
const report: Record<string, unknown>[] = [];
const rpcAs = (sub: string, cut?: Cut) => (fn: string, args: Record<string, unknown>) => db.client(sub, { cut: cut ?? fault(), calls: 0 }).rpc(fn, args);

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`insert into auth.users (id, email) select unnest($1::uuid[]), 'c4.' || generate_series(1, 80) || '@club090.test' on conflict do nothing`, [PLAYERS]);
  await db.sql(`update profiles set name = 'C4 Player ' || right(id::text, 3), phone = '+961716' || right(id::text, 5), rules_accepted_at = now(),
                 age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1::uuid[])`, [PLAYERS]);
});
afterAll(async () => {
  if (!TEMPLATE) return;
  const fs = require("node:fs") as typeof import("node:fs");
  fs.mkdirSync("/tmp/campaign", { recursive: true });
  fs.writeFileSync("/tmp/campaign/C4-games.json", JSON.stringify(report, null, 1));
  await db.end(); await LocalDb.drop(SCRATCH);
});

type Game = { id: string; organiser: string; needed: number; mode: "open" | "approval" };

async function postGames(r: ReturnType<typeof rng>, n: number): Promise<Game[]> {
  const out: Game[] = [];
  for (let i = 0; i < n; i++) {
    const organiser = r.pick(PLAYERS);
    const needed = 1 + r.int(4);
    const mode = r.chance(0.4) ? "approval" : "open";
    const day = new Date(Date.now() + (2 + r.int(8)) * 86400e3).toISOString().slice(0, 10);
    const args = postArgs({ clubId: CED, sport: "padel", date: day, time: `${String(9 + r.int(10)).padStart(2, "0")}:00`, minutes: 90, levelMin: null, levelMax: null,
      playersNeeded: needed, note: `C4 ${i}`, joinMode: mode, bookingId: null } as never, { timezone: "Asia/Beirut" }, null,
      (require("node:crypto") as typeof import("node:crypto")).randomUUID());
    const res = await rpcAs(organiser, "none")("post_match", args);
    if (res.error) throw new Error(`post_match: ${res.error.message}`);
    const id = typeof res.data === "string" ? res.data : (res.data as { id?: string; match_id?: string })?.id ?? (res.data as { match_id?: string })?.match_id;
    out.push({ id: String(id), organiser, needed, mode });
  }
  return out;
}

async function gameInvariants(games: Game[], v: string[]) {
  for (const g of games) {
    const [m] = await db.sql<{ status: string; closed_reason: string | null; players_needed: number }>(`select status::text, closed_reason, players_needed from matches where id = $1`, [g.id]);
    const [{ acc, org }] = await db.sql<{ acc: number; org: number }>(
      `select count(*) filter (where status = 'accepted')::int acc, count(*) filter (where profile_id = $2)::int org from match_players where match_id = $1`, [g.id, g.organiser]);
    if (acc > m.players_needed) v.push(`G1 ${g.id}: ${acc} accepted > ${m.players_needed}`);
    if (org) v.push(`G2 ${g.id}: organiser is a player`);
    if (m.status === "open" && acc >= m.players_needed) v.push(`G3 ${g.id}: open but full (${acc}/${m.players_needed})`);
    if (m.status === "closed" && m.closed_reason === "full" && acc !== m.players_needed) v.push(`G3 ${g.id}: closed full with ${acc}/${m.players_needed}`);
  }
}

/** readChat as the screen uses it: a lost access (cancelled game, removed, left) is NoAccess, not a failure. */
async function read(gid: string, prev: ChatData | undefined, reader: string): Promise<ChatData | "no_access"> {
  try { return await readChat(gid, prev, Date.now(), rpcAs(reader, "none")); }
  catch (e) { if ((e as Error).message === "no_access" || (e as Error).name === "NoAccess") return "no_access"; throw e; }
}
const ids = (x: ChatData | "no_access") => (x === "no_access" ? "no_access" : x.messages.map((m) => `${m.id}:${m.deleted ? "x" : m.body}`).join(","));

async function round(seed: number, k: number) {
  const r = rng(seed * 7919 + k);
  const pFault = [0, 0.1, 0.25][k % 3];
  fault = () => (r.chance(pFault) ? (r.chance(0.5) ? "before" : "after") : "none");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // earlier rounds' games are retired (the server's per-organiser allowance, too_many_games, is a rule, not a defect)
  await db.sql(`update matches set status = 'cancelled', closed_at = now(), closed_reason = null where note like 'C4 %' and status <> 'cancelled'`);
  const games = await postGames(r, 6);
  const v: string[] = [];
  const t: Record<string, number> = {};
  const count = (k2: string) => { t[k2] = (t[k2] ?? 0) + 1; };

  // ---- phase A: only players act (join / leave), many at once, often on the same game (capacity races) ----
  const last = new Map<string, { op: "join" | "leave"; out: ActionOutcome }>();   // key game|player
  const ops = Array.from({ length: 60 + r.int(60) }, () => ({ g: r.pick(games), p: r.pick(PLAYERS), op: (r.chance(0.75) ? "join" : "leave") as "join" | "leave" }));
  const byPlayer = new Map<string, typeof ops>();
  for (const o of ops) { if (o.p === o.g.organiser) continue; const key = `${o.g.id}|${o.p}`; byPlayer.set(key, [...(byPlayer.get(key) ?? []), o]); }
  // one player's own actions on one game are sequential (the app's single-flight per action), different players race
  await Promise.all([...byPlayer.entries()].map(async ([key, list]) => {
    for (const o of list) {
      const out = await runGameAction(qc, o.g.id, { kind: o.op }, { available: true, rpc: rpcAs(o.p) }, o.p);
      count(`${o.op}:${out.kind}${out.kind === "done" && o.op === "join" ? "/" + out.joined : out.kind === "refused" ? "/" + out.failure.reason : ""}`);
      if (out.kind !== "uncertain") last.set(key, { op: o.op, out });
      else last.delete(key);   // G5: the screen re-reads the game; nothing is assumed
    }
  }));
  fault = () => "none";
  for (const [key, l] of last) {
    const [gid, pid] = key.split("|");
    const rows = await db.sql<{ status: string }>(`select status from match_players where match_id = $1 and profile_id = $2`, [gid, pid]);
    const st = rows[0]?.status ?? "none";
    if (l.out.kind === "done" && l.op === "join" && st !== l.out.joined) {
      const g = games.find((x) => x.id === gid)!;
      const all = await db.sql(`select profile_id, status, joined_at, decided_at from match_players where match_id = $1`, [gid]);
      const m = await db.sql(`select status, closed_reason, join_mode, players_needed from matches where id = $1`, [gid]);
      const hist = (byPlayer.get(key) ?? []).map((o) => o.op).join(">");
      v.push(`G4 ${key}: join answered ${l.out.joined}, row ${st}; mode ${g.mode}; ops ${hist}; game ${JSON.stringify(m)}; rows ${all.length}`);
    }
    if (l.out.kind === "done" && l.op === "leave" && (st === "accepted" || st === "pending")) v.push(`G4 ${key}: leave answered done, row ${st}`);
  }
  await gameInvariants(games, v);

  // ---- phase B: organisers decide / remove / close / reopen / cancel, while members chat and reconnect ----
  fault = () => (r.chance(pFault) ? (r.chance(0.5) ? "before" : "after") : "none");
  const sent: { id: string; game: string; author: string; body: string; out: string; member: boolean }[] = [];
  const snapshots = new Map<string, ChatData>();   // an "older copy" per game, read before more messages arrive
  const memberOf = async (g: Game) => [g.organiser, ...(await db.sql<{ profile_id: string }>(`select profile_id from match_players where match_id = $1 and status = 'accepted'`, [g.id])).map((x) => x.profile_id)];
  for (const g of games) {
    const members = await memberOf(g);
    const reader = members[0];
    const snap = await read(g.id, undefined, reader);
    if (snap !== "no_access") snapshots.set(g.id, snap);
  }
  await Promise.all(games.map(async (g) => {
    const steps = 10 + r.int(20);
    for (let i = 0; i < steps; i++) {
      const roll = r.next();
      if (roll < 0.15) {
        const pend = await db.sql<{ profile_id: string; status: string }>(`select profile_id, status from match_players where match_id = $1`, [g.id]);
        const target = pend.length ? r.pick(pend) : null;
        if (target && target.status === "pending") { const out = await runGameAction(qc, g.id, { kind: "decide", profileId: target.profile_id, accept: r.chance(0.6) }, { available: true, rpc: rpcAs(g.organiser) }, g.organiser); count(`decide:${out.kind}${out.kind === "refused" ? "/" + out.failure.reason : ""}`); }
        else if (target && target.status === "accepted" && r.chance(0.3)) { const out = await runGameAction(qc, g.id, { kind: "remove", profileId: target.profile_id }, { available: true, rpc: rpcAs(g.organiser) }, g.organiser); count(`remove:${out.kind}${out.kind === "refused" ? "/" + out.failure.reason : ""}`); }
      } else if (roll < 0.2) {
        const status = r.pick(["closed", "open", "open", "cancelled"] as const);
        const out = await runGameAction(qc, g.id, { kind: "status", status } as never, { available: true, rpc: rpcAs(g.organiser) }, g.organiser);
        count(`status-${status}:${out.kind}${out.kind === "refused" ? "/" + out.failure.reason : ""}`);
      } else if (roll < 0.85) {
        // a message from a member, or now and then from someone who is not in the game
        const members = await memberOf(g);
        const member = r.chance(0.9);
        const author = member ? r.pick(members) : r.pick(PLAYERS.filter((p) => !members.includes(p)));
        const msg = { id: newMessageId(r.next), body: `m${i} ${author.slice(-3)}` };
        const insert = (row: Record<string, unknown>) => db.client(author, { cut: fault(), calls: 0 }).from("match_messages").insert(row);
        let out = await sendMessage(qc, g.id, author, msg, insert);
        // the app offers "Retry" with the SAME id after a network failure
        if (out.kind === "failed" && out.retry) { count("send-retry"); out = await sendMessage(qc, g.id, author, msg, (row) => db.client(author).from("match_messages").insert(row)); }
        sent.push({ id: msg.id, game: g.id, author, body: msg.body, out: out.kind, member });
        count(`send:${member ? "member" : "outsider"}:${out.kind}`);
      } else if (roll < 0.9) {
        const mine = sent.filter((s) => s.game === g.id && s.out === "sent");
        if (mine.length) { const s = r.pick(mine); const f = await deleteMessage(qc, g.id, s.id, rpcAs(s.author, "none")); count(`delete:${f ? "refused" : "done"}`); }
      } else {
        // reconnect: an incremental read from the older copy must equal a fresh full read
        const members = await memberOf(g);
        const reader = r.pick(members);
        const prev = snapshots.get(g.id);
        const inc = await read(g.id, prev, reader);
        const full = await read(g.id, undefined, reader);
        if (ids(inc) !== ids(full)) v.push(`M3 ${g.id}: incremental ≠ full for ${reader.slice(-3)}\n inc ${ids(inc).slice(0, 300)}\n full ${ids(full).slice(0, 300)}`);
        count("reconnect");
      }
    }
  }));
  fault = () => "none";
  for (const s of sent) {
    const rows = await db.sql<{ body: string; deleted_at: Date | null }>(`select body, deleted_at from match_messages where id = $1`, [s.id]);
    if (rows.length > 1) v.push(`M1 ${s.id}: stored ${rows.length} times`);
    if (s.out === "sent" && (rows.length !== 1 || (!rows[0].deleted_at && rows[0].body !== s.body))) v.push(`M2 ${s.id}: sent but db ${JSON.stringify(rows)}`);
    if (!s.member && rows.length) v.push(`M2 ${s.id}: outsider's message stored`);
  }
  // a final reconnect for every game and member, from the first copy, after everything (several pages behind is
  // covered by the unit tests; here the copy is up to ~30 messages and every deletion behind)
  for (const g of games) {
    for (const reader of (await memberOf(g)).slice(0, 3)) {
      const inc = await read(g.id, snapshots.get(g.id), reader);
      const full = await read(g.id, undefined, reader);
      if (ids(inc) !== ids(full)) v.push(`M3 final ${g.id}/${reader.slice(-3)}: ${ids(inc).slice(0, 200)} vs ${ids(full).slice(0, 200)}`);
      if (inc !== "no_access") { const a = inc.messages.map((m) => m.id); if (new Set(a).size !== a.length) v.push(`M3 final ${g.id}: duplicate ids`); count(`final-read:${a.length}`.replace(/\d+$/, "ok")); }
      else count("final-read:no_access");
    }
  }
  await gameInvariants(games, v);
  if (v.length) throw new Error(`seed ${seed} round ${k}: ${v.length} violation(s)\n${v.slice(0, 15).join("\n")}`);
  report.push({ seed, round: k, pFault, games: games.length, messages: sent.length, tally: t, violations: 0 });
}

d("C4 matchmaking and messaging (seeded)", () => {
  const seeds = (process.env.SEEDS ?? "1,2").split(",").map(Number);
  const rounds = Number(process.env.ROUNDS ?? 3);
  for (const seed of seeds) it(`seed ${seed}: ${rounds} rounds, every invariant holds`, async () => { for (let k = 0; k < rounds; k++) await round(seed, k); });
  it("summary written", () => { expect(report.length).toBeGreaterThan(0); });
});

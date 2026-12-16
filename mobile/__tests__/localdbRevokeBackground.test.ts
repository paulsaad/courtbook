/**
 * Round 2, WS7 (16 Dec, Paul): staff revocation while the app is in the background, end to end on a REAL local
 * database: the app's real live poller (lib/desk/livePoller) driving the app's real desk client (serverSource) for a
 * receptionist watching today's calendar. The app goes to the background; the owner removes the receptionist; the
 * poller must send NOTHING while backgrounded; on return to the front it asks once, is refused, tells the screen,
 * and a fresh membership read has no club. LOCAL ONLY (LOCAL_DB).
 */
import { LocalDb, dbName, CED, PEOPLE, U } from "./fixtures/localdb/pgrest";
import { serverSource, type RpcClient } from "../lib/desk/source";
import { createLivePoller } from "../lib/desk/livePoller";
import { isAccessRefusal, resolveClub } from "../lib/desk/access";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(60_000);
const SCRATCH = "aux_ws7_revoke";
let db: LocalDb;
const SUB = U(9);
beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`insert into auth.users (id, email) values ($1, 'ws7.staff@club090.test') on conflict do nothing`, [SUB]);
  await db.sql(`update profiles set name = 'WS7 Staff', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [SUB]);
  await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist')`, [CED, SUB]);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

d("WS7 revoked while backgrounded", () => {
  it("background: no request; owner revokes; front: one request, refused, the screen is told, memberships have no club", async () => {
    let calls = 0;
    const net = { cut: "none" as const, calls: 0 };
    const me = serverSource({ rpc: (fn: string, a?: Record<string, unknown>) => { calls++; return db.client(SUB, net).rpc(fn, a ?? {}); }, from: (t: string) => db.client(SUB, net).from(t) } as unknown as RpcClient);
    const [{ from, to }] = await db.sql<{ from: string; to: string }>(`select ((now() at time zone 'Asia/Beirut')::date at time zone 'Asia/Beirut')::text "from", (((now() at time zone 'Asia/Beirut')::date + 1) at time zone 'Asia/Beirut')::text "to"`);
    const poller = createLivePoller(async (key) => {
      const [, clubId, f, t] = key.split("|");
      const r = await me.dayVersion(clubId, f, t);
      if (r.kind === "error" && isAccessRefusal(r.message)) return { kind: "refused" };
      return r.kind === "ok" ? { kind: "ok", value: r.value } : { kind: "error" };
    }, { every: 200, active: true });
    let refused = 0, changes = 0;
    const stop = poller.subscribe(`me|${CED}|${from}|${to}`, () => { changes++; }, () => { refused++; });
    await new Promise((r) => setTimeout(r, 700));
    expect(calls).toBeGreaterThan(1);                    // polling while in front
    expect(refused).toBe(0);
    poller.setActive(false);                             // the app goes to the background
    await new Promise((r) => setTimeout(r, 300));
    const atBackground = calls;
    expect((await serverSource(db.client(PEOPLE.owner) as unknown as RpcClient).changeMember(CED, SUB, "remove")).kind).toBe("ok");
    await new Promise((r) => setTimeout(r, 1500));
    expect(calls).toBe(atBackground);                    // nothing at all while backgrounded
    poller.setActive(true);                              // back to the front
    await new Promise((r) => setTimeout(r, 500));
    expect(refused).toBeGreaterThanOrEqual(1);           // told within one request
    expect(calls - atBackground).toBeLessThanOrEqual(3); // one at once, then the refusal back-off
    const m = await me.memberships();
    expect(m.kind === "ok" ? resolveClub(m.value, CED) : "unread").toBeNull();
    stop();
    void changes;
  });
});

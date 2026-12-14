/**
 * 14 Dec (WS4/WS5 Journey A): a manager or owner reopens a closed court from the phone, with the website's own call
 * (DayCalendar "Remove block": delete one row of blocks, RLS "blocks: staff delete"). A delete the policy refuses
 * removes nothing and raises nothing, so the row is read again: never reported as reopened unless it is gone.
 */
import { serverSource } from "../lib/desk/source";
import { sampleSource } from "../lib/desk/sample";
import { offers } from "../lib/desk/access";

type Rows = { id: string }[];
function fakeDb(onDelete: () => { data: Rows | null; error: { message: string } | null } | Promise<never>, stillThere: boolean, myClubs: string[] = ["club-1"]) {
  const calls: string[] = [];
  const db = {
    rpc: jest.fn(async (fn: string) => { calls.push(`rpc ${fn}`); return { data: myClubs.map((club_id) => ({ club_id })), error: null }; }),
    from: (t: string) => ({
      delete: () => ({ eq: (c1: string, v1: string) => ({ eq: (c2: string, v2: string) => ({ select: async (cols: string) => { calls.push(`delete ${t} ${c1}=${v1} ${c2}=${v2} returning ${cols}`); return onDelete(); } }) }) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => { calls.push(`read ${t}`); return { data: stillThere ? { id: "b1" } : null, error: null }; } }) }),
    }),
  };
  return { db, calls };
}

it("removed: exactly the named block of the named club, nothing else", async () => {
  const { db, calls } = fakeDb(() => ({ data: [{ id: "b1" }], error: null }), false);
  const r = await serverSource(db as never).reopenCourt("club-1", "b1");
  expect(r).toEqual({ kind: "ok", value: "removed", origin: "server" });
  expect(calls).toEqual(["delete blocks id=b1 club_id=club-1 returning id"]);
});

it("the policy refused (0 rows, the block still there): forbidden, never 'reopened'", async () => {
  const { db, calls } = fakeDb(() => ({ data: [], error: null }), true);
  expect(await serverSource(db as never).reopenCourt("club-1", "b1")).toEqual({ kind: "error", message: "forbidden" });
  expect(calls[1]).toBe("read blocks");
});

it("already gone (someone else reopened it): said as such, only after the membership is read again", async () => {
  const { db, calls } = fakeDb(() => ({ data: [], error: null }), false);
  expect(await serverSource(db as never).reopenCourt("club-1", "b1")).toEqual({ kind: "ok", value: "already_gone", origin: "server" });
  expect(calls[2]).toBe("rpc my_clubs");
});

it("removed from the club meanwhile: the block is hidden, not gone, so it is 'forbidden', never 'already reopened'", async () => {
  const { db } = fakeDb(() => ({ data: [], error: null }), false, ["other-club"]);
  expect(await serverSource(db as never).reopenCourt("club-1", "b1")).toEqual({ kind: "error", message: "forbidden" });
});

it("a lost answer is an error (the screen re-reads the day and never says it was saved)", async () => {
  const { db } = fakeDb(() => Promise.reject(new Error("Network request failed")), false);
  const r = await serverSource(db as never).reopenCourt("club-1", "b1");
  expect(r.kind).toBe("error");
});

it("sample workspace: removes its own closure; another club's is refused", async () => {
  const s = sampleSource();
  const m = await s.memberships();
  const club = m.kind === "ok" ? m.value[0].club_id : "";
  const info = await s.club(club);
  const court = info.kind === "ok" ? info.value.courts[0].id : "";
  const far = new Date(Date.now() + 5 * 86400000); far.setUTCHours(6, 0, 0, 0);
  const id = await s.closeCourt(club, court, far.toISOString(), new Date(far.getTime() + 3600000).toISOString(), "Maintenance");
  expect(id.kind).toBe("ok");
  expect(await s.reopenCourt("not-my-club", id.kind === "ok" ? id.value : "")).toEqual({ kind: "error", message: "forbidden" });
  expect((await s.reopenCourt(club, id.kind === "ok" ? id.value : "")).kind).toBe("ok");
});

it("offered to receptionists, managers and owners, like closing (Paul 14 Dec; the database decides again)", () => {
  expect(offers("receptionist", "close_court")).toBe(true);
  expect(offers("manager", "close_court")).toBe(true);
  expect(offers("owner", "close_court")).toBe(true);
  expect(offers(null, "close_court")).toBe(false);
});

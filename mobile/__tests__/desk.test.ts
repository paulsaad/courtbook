import { cellLabel, clockMinutes, courtDay, filterCourts, summarise } from "../lib/desk/calendar";
import { beginWalkIn, classify, forgetAllWalkIns, keyOf, pendingWalkIns, settleWalkIn, type KV, type WalkIn } from "../lib/desk/walkIn";
import { deskScope, isAccessRefusal, offers, resolveClub } from "../lib/desk/access";
import { SAMPLE_CLUBS, localMidnight, sampleSource, sampleWeek } from "../lib/desk/sample";
import { serverSource, type RpcClient } from "../lib/desk/source";
import type { DeskBooking, DeskClub, DeskCourt, Membership } from "../lib/desk/types";

const club: DeskClub = { id: "c", name: "C", timezone: "Asia/Beirut", open_time: "08:00:00", close_time: "12:00:00", slot_minutes: 30,
  min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 6, payment_mode: "at_desk" };
const court: DeskCourt = { id: "k1", name: "Padel 1", sport: "padel" };
// 2026-12-10 is winter time in Beirut (UTC+2)
const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 10, h - 2, m)).toISOString();
const bk = (o: Partial<DeskBooking>): DeskBooking => ({ id: "b", court_id: "k1", player_id: null, guest_name: "Guest", guest_phone: null, start_at: iso(9), end_at: iso(10),
  status: "confirmed", source: "desk", price_usd: 40, fee_usd: 0, hold_expires_at: null, cancelled_at: null, ...o });

describe("reception calendar layout (pure; the database still decides on submit)", () => {
  it("splits free time on the slot grid around bookings, holds and closures", () => {
    const cells = courtDay(club, court, [bk({ id: "b1" }), bk({ id: "h1", start_at: iso(10, 30), end_at: iso(11, 30), status: "pending", hold_expires_at: iso(10, 5) })],
      [{ id: "x", court_id: "k1", start_at: iso(11, 30), end_at: iso(12), reason: "Repairs" }], -1);
    expect(cells.map((c) => `${c.kind}@${c.start}-${c.end}`)).toEqual([
      "free@480-510", "free@510-540", "booking@540-600", "free@600-630", "hold@630-690", "closed@690-720",
    ]);
  });
  it("cancelled bookings free their period; a no-show still occupies it", () => {
    const cells = courtDay(club, court, [bk({ status: "cancelled" }), bk({ id: "n", start_at: iso(11), end_at: iso(12), status: "no_show" })], [], -1);
    expect(cells.filter((c) => c.kind === "free")).toHaveLength(6);
    expect(cells.some((c) => c.kind === "booking" && c.start === 660)).toBe(true);
  });
  it("marks passed periods (not tappable) from the current minute", () => {
    const cells = courtDay(club, court, [], [], 9 * 60 + 10);
    expect(cells.filter((c) => c.past).map((c) => c.start)).toEqual([480, 510]);
  });
  it("other courts' bookings and periods outside opening hours are ignored", () => {
    const cells = courtDay(club, court, [bk({ court_id: "k2" }), bk({ start_at: iso(6), end_at: iso(7) })], [], -1);
    expect(cells.every((c) => c.kind === "free")).toBe(true);
    expect(cells).toHaveLength(8);
  });
  it("midnight closing (00:00 and 23:59) counts as the end of the day", () => {
    expect(clockMinutes("00:00:00")).toBe(1440);
    expect(clockMinutes("23:59:00")).toBe(1440);
    expect(courtDay({ ...club, open_time: "22:00:00", close_time: "00:00:00" }, court, [], [], -1)).toHaveLength(4);
  });
  it("filters by sport and court; an unknown court keeps the sport's courts", () => {
    const courts: DeskCourt[] = [court, { id: "k2", name: "Tennis", sport: "tennis" }, { id: "k3", name: "Padel 2", sport: "padel" }];
    expect(filterCourts(courts, "padel", null).map((c) => c.id)).toEqual(["k1", "k3"]);
    expect(filterCourts(courts, null, "k2").map((c) => c.id)).toEqual(["k2"]);
    expect(filterCourts(courts, "padel", "gone").map((c) => c.id)).toEqual(["k1", "k3"]);
  });
  it("labels every state in words (screen readers; never colour alone)", () => {
    const [free] = courtDay(club, court, [], [], -1);
    expect(cellLabel(free, "Padel 1", club.timezone)).toBe("Padel 1, 08:00 to 08:30, free");
    const hold = courtDay(club, court, [bk({ status: "pending", hold_expires_at: iso(9, 5), guest_name: null, player_id: "p" })], [], -1).find((c) => c.kind === "hold")!;
    expect(cellLabel(hold, "Padel 1", club.timezone)).toBe("Padel 1, 09:00 to 10:00, on hold until 09:05, App player");
    const closed = courtDay(club, court, [], [{ id: "x", court_id: "k1", start_at: iso(8), end_at: iso(9), reason: "Rain" }], -1)[0];
    expect(cellLabel(closed, "Padel 1", club.timezone)).toBe("Padel 1, 08:00 to 09:00, closed: Rain");
  });
  it("summarises a court for clubs with many courts", () => {
    const cells = courtDay(club, court, [bk({})], [], 9 * 60 + 15);
    const sm = summarise(cells, court, 9 * 60 + 15);
    expect(sm.now?.kind).toBe("booking");
    expect(sm.nextFree).toBe(600);
    expect(sm.booked).toBe(1);
  });
});

const memKV = (): KV & { keys(): Promise<string[]>; m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, async get(k) { return m.get(k) ?? null; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); }, async keys() { return [...m.keys()]; } };
};
const w: WalkIn = { club: "c", court: "k1", start: iso(9), end: iso(10), name: " Rami  Haddad ", phone: "+961 3 000 001" };

describe("walk-in submissions: one request id per submission (0128), kept until the outcome is known", () => {
  it("the same details reuse the same id (a second tap, a retry after a lost answer, the app reopened)", async () => {
    const kv = memKV(); let n = 0; const id = () => `id${++n}`;
    const a = await beginWalkIn(kv, "acc.c", w, id);
    const b = await beginWalkIn(kv, "acc.c", { ...w, name: "Rami Haddad" }, id);
    expect(b.id).toBe(a.id);
    const c = await beginWalkIn(kv, "acc.c", { ...w, end: iso(10, 30) }, id);
    expect(c.id).not.toBe(a.id);
    expect((await pendingWalkIns(kv, "acc.c")).live).toHaveLength(2);
  });
  it("is scoped per account and club: another receptionist on this phone never sees or reuses it", async () => {
    const kv = memKV(); let n = 0; const id = () => `id${++n}`;
    await beginWalkIn(kv, deskScope("alice", "c"), w, id);
    expect((await pendingWalkIns(kv, deskScope("bob", "c"))).live).toHaveLength(0);
    expect((await beginWalkIn(kv, deskScope("bob", "c"), w, id)).id).toBe("id2");
  });
  it("settled submissions are forgotten with the guest's details; older than 24 h are dropped", async () => {
    const kv = memKV();
    const p = await beginWalkIn(kv, "s", w, () => "x", 0);
    await settleWalkIn(kv, "s", p.id);
    expect(kv.m.size).toBe(0);
    await beginWalkIn(kv, "s", w, () => "y", 0);
    const r = await pendingWalkIns(kv, "s", 24 * 3600_000 + 1);
    expect(r.expired.map((e) => e.id)).toEqual(["y"]);
    expect(r.live).toHaveLength(0);
  });
  it("sign-out forgets every unconfirmed walk-in on the phone", async () => {
    const kv = memKV();
    await beginWalkIn(kv, "a.c", w, () => "1"); await beginWalkIn(kv, "b.d", w, () => "2"); await kv.set("other", "keep");
    expect(await forgetAllWalkIns(kv)).toBe(2);
    expect([...kv.m.keys()]).toEqual(["other"]);
  });
  it("normalises spaces in the name, not in other fields", () => {
    expect(keyOf(w)).toBe(keyOf({ ...w, name: "Rami Haddad" }));
    expect(keyOf(w)).not.toBe(keyOf({ ...w, phone: "+9613000001" }));
  });
});

describe("what the desk is told: never 'failed' when it may have been booked", () => {
  it.each([
    [{ data: [{ booking_id: "b1", replayed: false }] }, "booked"],
    [{ data: [{ booking_id: "b1", replayed: true }] }, "booked"],
    [{ error: { message: "slot_taken" } }, "refused"],
    [{ error: { message: "bad_duration" } }, "refused"],
    [{ error: { message: 'conflicting key value violates exclusion constraint "no_overlap" (23P01)' } }, "refused"],
    [{ error: { message: "request_withdrawn" } }, "withdrawn"],
    [{ error: { message: "canceling statement due to statement timeout" } }, "uncertain"],
    [{ error: { message: "TypeError: Network request failed" } }, "uncertain"],
    [{ networkLost: true }, "uncertain"],
    [{ data: null }, "uncertain"],
  ])("%j → %s", (r, kind) => { expect(classify(r as never).kind).toBe(kind); });
  it("a refusal is explained in the website's words", () => {
    const o = classify({ error: { message: "slot_taken" } });
    expect(o.kind === "refused" && o.text).toBe("That slot was just taken.");
  });
});

describe("what the workspace offers each rank (the server decides again on every call)", () => {
  it("reception: desk work and the day's money, no dashboard, reports, closures or team", () => {
    for (const a of ["today", "calendar", "find", "walk_in", "booking_actions", "money_record", "money_day"] as const) expect(offers("receptionist", a)).toBe(true);
    for (const a of ["dashboard", "reports", "close_court", "settings_edit", "team"] as const) expect(offers("receptionist", a)).toBe(false);
  });
  it("manager: closures, settings and team; NOT the dashboard or reports (O-R2 open)", () => {
    expect(offers("manager", "close_court")).toBe(true);
    expect(offers("manager", "dashboard")).toBe(false);
    expect(offers("manager", "reports")).toBe(false);
  });
  it("owner: everything; nobody without a rank", () => {
    expect(offers("owner", "reports")).toBe(true);
    expect(offers(null, "today")).toBe(false);
  });
  it("re-resolves the club from a fresh list: a club the account left is not kept", () => {
    const m: Membership[] = [{ club_id: "a", slug: "a", name: "A", rank: "owner" }, { club_id: "b", slug: "b", name: "B", rank: "receptionist" }];
    expect(resolveClub(m, "b")?.rank).toBe("receptionist");
    expect(resolveClub(m.slice(0, 1), "b")?.club_id).toBe("a");
    expect(resolveClub(m, "gone")).toBeNull();
    expect(resolveClub([], "a")).toBeNull();
    expect(resolveClub(null, "a")).toBeNull();
  });
  it("recognises the refusals that end club access", () => {
    expect(isAccessRefusal({ message: "forbidden" })).toBe(true);
    expect(isAccessRefusal("not_staff")).toBe(true);
    expect(isAccessRefusal({ message: "slot_taken" })).toBe(false);
  });
});

describe("sample club (labelled synthetic stand-in): behaves like the server where the desk depends on it", () => {
  const now = new Date(Date.UTC(2026, 11, 10, 8, 0));   // 10:00 Beirut
  const day0 = localMidnight(now);
  const t = (h: number, m = 0) => new Date(day0.getTime() + (h * 60 + m) * 60_000).toISOString();
  it("books a free period once; the same request id replays; another id is refused slot_taken", async () => {
    const src = sampleSource({ now: () => now });
    const c = (await src.club(SAMPLE_CLUBS.busy));
    if (c.kind !== "ok") throw new Error("club");
    const court = c.value.courts[2].id;
    const walk: WalkIn = { club: SAMPLE_CLUBS.busy, court, start: t(14), end: t(15), name: "Test", phone: "" };
    const a = await src.walkIn(walk, "r1");
    const b = await src.walkIn(walk, "r1");
    const d = await src.walkIn(walk, "r2");
    expect(a.kind).toBe("booked");
    expect(b.kind === "booked" && b.replayed).toBe(true);
    expect(a.kind === "booked" && b.kind === "booked" && a.booking_id === b.booking_id).toBe(true);
    expect(d.kind === "refused" && d.code).toBe("slot_taken");
  });
  it("a withdrawn request books nothing, even if sent afterwards", async () => {
    const src = sampleSource({ now: () => now });
    const c = await src.club(SAMPLE_CLUBS.busy); if (c.kind !== "ok") throw new Error();
    const walk: WalkIn = { club: SAMPLE_CLUBS.busy, court: c.value.courts[4].id, start: t(11), end: t(12), name: "X", phone: "" };
    expect((await src.withdraw(SAMPLE_CLUBS.busy, "w1")).kind).toBe("ok");
    expect((await src.walkIn(walk, "w1")).kind).toBe("withdrawn");
  });
  it("refuses another club's data (0 rows, not a leak)", async () => {
    const src = sampleSource({ now: () => now, memberships: [{ club_id: SAMPLE_CLUBS.fresh, slug: "k", name: "K", rank: "manager" }] });
    expect((await src.day(SAMPLE_CLUBS.busy, t(0), t(24))).kind).toBe("error");
    expect((await src.club(SAMPLE_CLUBS.busy)).kind).toBe("error");
  });
  it("dashboard: Main's synthetic week, unavailable is never zero", () => {
    const [p1, p3, , t2] = sampleWeek();
    expect(p1.occupancy_pct).toEqual({ value: 72.6 });
    expect(p1.revenue_cents).toEqual({ value: 308000 });
    expect(p1.per_played_hour_cents).toEqual({ value: 4000 });
    expect(p3.occupancy_pct).toEqual({ value: 61.3 });
    expect(t2.occupancy_pct.value).toBeNull();
  });
  it("the sample's totals agree with its own rows (the same arithmetic Main's report must satisfy)", async () => {
    const r = await sampleSource({ now: () => now }).dashboard(SAMPLE_CLUBS.busy, "a", "b");
    if (r.kind !== "ok") throw new Error("dashboard");
    const live = r.value.by_court.filter((c) => c.played_h.value !== null);
    const sum = (f: (c: (typeof live)[number]) => number) => live.reduce((n, c) => n + f(c), 0);
    const played = sum((c) => c.played_h.value!), open = sum((c) => c.open_h.value! - c.blocked_h.value!);
    expect(r.value.revenue_cents.value).toBe(sum((c) => c.revenue_cents.value!));
    expect(r.value.occupancy_pct.value).toBe(Math.round((played / open) * 1000) / 10);
    for (const c of live) expect(c.occupancy_pct.value).toBe(Math.round((c.played_h.value! / (c.open_h.value! - c.blocked_h.value!)) * 1000) / 10);
    expect(r.value.by_sport.reduce((n, x) => n + x.revenue_cents, 0)).toBe(r.value.revenue_cents.value);
    expect((r.value.received_cents.value ?? 0) + (r.value.outstanding_cents.value ?? 0)).toBe(r.value.revenue_cents.value);
  });
  it("recording a payment twice with one request id records it once", async () => {
    const src = sampleSource({ now: () => now });
    const a = await src.recordPayment(SAMPLE_CLUBS.busy, "b", "cash", 4000, "m1");
    const b = await src.recordPayment(SAMPLE_CLUBS.busy, "b", "cash", 4000, "m1");
    expect(a.kind === "ok" && b.kind === "ok" && a.value.entry_id === b.value.entry_id && b.value.replayed).toBe(true);
    const day = await src.moneyDay(SAMPLE_CLUBS.busy, new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(now));
    expect(day.kind === "ok" && day.value.cash_cents).toBe(8000);
  });
});

describe("server source: the website's functions, and 'not available' (never invented) where Main's are missing", () => {
  const fake = (answers: Record<string, { data?: unknown; error?: { message?: string; code?: string } | null }>, calls: unknown[] = []): RpcClient =>
    ({ rpc: async (fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return { data: answers[fn]?.data ?? null, error: answers[fn]?.error ?? null }; } } as unknown as RpcClient);
  it("my_club_memberships missing → unavailable (club mode stays closed)", async () => {
    const r = await serverSource(fake({ my_club_memberships: { error: { code: "PGRST202", message: "Could not find the function" } } })).memberships();
    expect(r.kind).toBe("unavailable");
  });
  it("walk-in sends exactly staff_book_req with the request id, trimmed details", async () => {
    const calls: unknown[] = [];
    const r = await serverSource(fake({ staff_book_req: { data: [{ booking_id: "b9", replayed: false }] } }, calls)).walkIn(w, "req-1");
    expect(r.kind).toBe("booked");
    expect(calls).toEqual([["staff_book_req", { p_club: "c", p_court: "k1", p_start: w.start, p_end: w.end, p_name: "Rami  Haddad", p_phone: "+961 3 000 001", p_request: "req-1" }]]);
  });
  it("a thrown network error is uncertain, never refused", async () => {
    const src = serverSource({ rpc: async () => { throw new TypeError("Network request failed"); } } as unknown as RpcClient);
    expect((await src.walkIn(w, "r")).kind).toBe("uncertain");
  });
  it("desk_request_outcome: a row means it landed; none means never received", async () => {
    expect(await serverSource(fake({ desk_request_outcome: { data: [{ booking_id: "b" }] } })).checkRequest("c", "r")).toEqual({ kind: "ok", value: "landed", origin: "server" });
    expect(await serverSource(fake({ desk_request_outcome: { data: [] } })).checkRequest("c", "r")).toEqual({ kind: "ok", value: "not_received", origin: "server" });
  });
  it("dashboard and money functions not deployed → unavailable", async () => {
    const miss = { error: { code: "PGRST202", message: "x" } };
    const src = serverSource(fake({ club_dashboard: miss, club_money_day: miss, record_reception_payment: miss }));
    expect((await src.dashboard("c", "a", "b")).kind).toBe("unavailable");
    expect((await src.moneyDay("c", "2026-12-10")).kind).toBe("unavailable");
    expect((await src.recordPayment("c", "b", "cash", 100, "r")).kind).toBe("unavailable");
  });
});

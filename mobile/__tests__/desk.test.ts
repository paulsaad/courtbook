import { cellLabel, clockMinutes, courtDay, filterCourts, summarise } from "../lib/desk/calendar";
import { beginWalkIn, classify, forgetAllWalkIns, keyOf, pendingWalkIns, settleWalkIn, type KV, type WalkIn } from "../lib/desk/walkIn";
import { deskScope, isAccessRefusal, offers, resolveClub } from "../lib/desk/access";
import { SAMPLE_CLUBS, localMidnight, sampleSource } from "../lib/desk/sample";
import { serverSource, type RpcClient } from "../lib/desk/source";
import type { DeskBooking, DeskClub, DeskCourt, Membership } from "../lib/desk/types";

const mem = (club_id: string, rank: Membership["rank"]): Membership =>
  ({ club_id, slug: club_id, name: club_id.toUpperCase(), rank, level: rank === "owner" ? 3 : rank === "manager" ? 2 : 1, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: true });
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
  it("reception: desk work and recording payments; no money totals, reports, closures, settings edits or team", () => {
    for (const a of ["today", "calendar", "find", "walk_in", "booking_actions", "money_record", "settings_view"] as const) expect(offers("receptionist", a)).toBe(true);
    for (const a of ["money_totals", "reports", "money_reports", "settings_edit", "team"] as const) expect(offers("receptionist", a)).toBe(false);
    expect(offers("receptionist", "close_court")).toBe(true);   // Paul 14 Dec (F1): as staff_block and the blocks delete policy
  });
  it("manager: the website's rank 2 — money totals, reports, closures, settings and team (the money WINDOW is the server's, D-M1)", () => {
    for (const a of ["close_court", "money_totals", "reports", "money_reports", "settings_edit", "team"] as const) expect(offers("manager", a)).toBe(true);
  });
  it("owner: everything; nobody without a rank", () => {
    expect(offers("owner", "reports")).toBe(true);
    expect(offers(null, "today")).toBe(false);
  });
  it("re-resolves the club from a fresh list: a club the account left is not kept", () => {
    const m: Membership[] = [mem("a", "owner"), mem("b", "receptionist")];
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
    const src = sampleSource({ now: () => now, memberships: [mem(SAMPLE_CLUBS.fresh, "manager")] });
    expect((await src.day(SAMPLE_CLUBS.busy, t(0), t(24))).kind).toBe("error");
    expect((await src.club(SAMPLE_CLUBS.busy)).kind).toBe("error");
  });
  it("money: one payment per request id; the same id with other details is request_conflict; never more than owed", async () => {
    const src = sampleSource({ now: () => now });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(now);
    const rows = await src.moneyDay(SAMPLE_CLUBS.busy, today);
    if (rows.kind !== "ok") throw new Error("money");
    const owing = rows.value.find((r) => r.outstanding_cents >= 2000)!;
    const o = owing.outstanding_cents;
    const r0 = owing.ledger_rev;
    const a = await src.recordPayment(owing.booking_id, 1000, "card", "m1", o, r0);
    const b = await src.recordPayment(owing.booking_id, 1000, "card", "m1", o, r0);          // replay: before the balance check
    const c = await src.recordPayment(owing.booking_id, 1500, "card", "m1", o, r0);
    const stale = await src.recordPayment(owing.booking_id, 500, "card", "m3", o, r0);      // the balance moved since
    const e = await src.recordPayment(owing.booking_id, o, "card", "m2", o - 1000, r0 + 1);
    const row = (x: unknown) => (x as { data: { entry_id: number; replayed: boolean }[] }).data[0];
    expect(row(a).replayed).toBe(false);
    expect(row(b)).toEqual({ ...row(a), replayed: true });
    expect(c.error?.message).toBe("request_conflict");
    expect(stale.error?.message).toBe("payment_changed_elsewhere");
    expect(e.error?.message).toBe("more_than_owed");
    expect(src.ledgerSize()).toBe(2);     // the seeded entry + one
  });
  it("money: cash needs the caller's own open drawer", async () => {
    const src = sampleSource({ now: () => now, me: "someone-else" });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(now);
    const rows = await src.moneyDay(SAMPLE_CLUBS.busy, today);
    if (rows.kind !== "ok") throw new Error("money");
    const owing = rows.value.find((r) => r.outstanding_cents > 0)!;
    expect((await src.recordPayment(owing.booking_id, 100, "cash", "m9", owing.outstanding_cents, owing.ledger_rev)).error?.message).toBe("no_open_session");
    expect((await src.openCash(SAMPLE_CLUBS.busy, 5000)).kind).toBe("ok");
    expect((await src.recordPayment(owing.booking_id, 100, "cash", "m9", owing.outstanding_cents, owing.ledger_rev)).data).toBeTruthy();
  });
  it("reports: managers are refused money beyond the server's window; reception gets no reports", async () => {
    const src = sampleSource({ now: () => now });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(now);
    expect((await src.period(SAMPLE_CLUBS.fresh, "2026-12-01", today)).kind).toBe("error");          // manager, 10 days
    expect((await src.period(SAMPLE_CLUBS.busy, "2026-12-01", today)).kind).toBe("ok");             // owner
    expect((await src.usage(SAMPLE_CLUBS.many, today, today)).kind).toBe("error");                   // reception
    const ov = await src.overview(SAMPLE_CLUBS.many, today);
    expect(ov.kind === "ok" && ov.value.money).toEqual({ state: "not_permitted" });
  });
});

describe("server source: the website's functions, and 'not available' (never invented) where Main's are missing", () => {
  const fake = (answers: Record<string, { data?: unknown; error?: { message?: string; code?: string } | null }>, calls: unknown[] = []): RpcClient =>
    ({ rpc: async (fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return { data: answers[fn]?.data ?? null, error: answers[fn]?.error ?? null }; } } as unknown as RpcClient);
  it("my_clubs missing → unavailable (club mode stays closed)", async () => {
    const r = await serverSource(fake({ my_clubs: { error: { code: "PGRST202", message: "Could not find the function" } } })).memberships();
    expect(r.kind).toBe("unavailable");
  });
  it("my_clubs rows map to memberships: role → rank, rank → level; an unknown role is dropped", async () => {
    const r = await serverSource(fake({ my_clubs: { data: [
      { club_id: "c1", slug: "cedars", name: "Cedars", role: "manager", rank: 2, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: true },
      { club_id: "c2", slug: "x", name: "X", role: "admin", rank: 9, timezone: "UTC", payment_mode: "at_desk", published: true, is_demo: false }] } })).memberships();
    expect(r.kind === "ok" && r.value).toEqual([{ club_id: "c1", slug: "cedars", name: "Cedars", rank: "manager", level: 2, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: true }]);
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
  it("0.9.0 reads not deployed → unavailable; an answer of another version is refused, not guessed", async () => {
    const miss = { error: { code: "PGRST202", message: "x" } };
    const src = serverSource(fake({ club_overview: miss, club_money_day: miss, club_usage_report: { data: { v: 2 } } }));
    expect((await src.overview("c", "2026-12-10")).kind).toBe("unavailable");
    expect((await src.moneyDay("c", "2026-12-10")).kind).toBe("unavailable");
    expect((await src.usage("c", "2026-12-04", "2026-12-10")).kind).toBe("error");
  });
  it("record_reception_payment: Main's six-argument call (club from the booking; the balance and ledger revision the screen showed)", async () => {
    const calls: unknown[] = [];
    await serverSource(fake({ record_reception_payment: { data: [{ entry_id: 7, outstanding_cents: 0, replayed: false }] } }, calls)).recordPayment("b1", 4800, "cash", "req-9", 4800, 3);
    expect(calls).toEqual([["record_reception_payment", { p_booking: "b1", p_amount_cents: 4800, p_method: "cash", p_request: "req-9", p_seen_outstanding_cents: 4800, p_seen_ledger_rev: 3 }]]);
  });
  it("the drawer, period report and team calls use Main's names and parameters", async () => {
    const calls: unknown[] = [];
    const src = serverSource(fake({ my_cash_session: { data: [] }, club_period_report: { data: [] } }, calls));
    expect(await src.cashSession("c")).toEqual({ kind: "ok", value: null, origin: "server" });
    await src.period("c", "2026-12-09", "2026-12-10");
    await src.openCash("c", 5000);
    await src.closeCash("s", 9000, "");
    await src.invite("c", "receptionist", "Rita");
    await src.decideInvitation("i", "confirm");
    await src.changeMember("c", "p", "remove");
    expect(calls).toEqual([
      ["my_cash_session", { p_club: "c" }], ["club_period_report", { p_club: "c", p_from: "2026-12-09", p_to: "2026-12-10" }],
      ["open_cash_session", { p_club: "c", p_float_cents: 5000 }], ["close_cash_session", { p_session: "s", p_counted_cents: 9000, p_note: "" }],
      ["create_club_invitation", { p_club: "c", p_role: "receptionist", p_note: "Rita" }], ["confirm_club_invitation", { p_invitation: "i", p_confirm: true }],
      ["club_remove_member", { p_club: "c", p_subject: "p" }]]);
  });
});

import { drawerAfterUncertain, isDecided } from "../lib/desk/drawer";
import { checkRange } from "../lib/desk/reportRange";

describe("cash drawer after an unclear answer (review 10 Dec): re-read the server, never 'nothing changed'", () => {
  const open = { kind: "ok" as const, origin: "server" as const, value: { session_id: "s1", opened_at: "x", float_cents: 0, cash_in_cents: 0 } };
  const none = { kind: "ok" as const, origin: "server" as const, value: null };
  it("open: says what the server shows", () => {
    expect(drawerAfterUncertain("open", open)).toMatchObject({ ok: true });
    expect(drawerAfterUncertain("open", none).text).toMatch(/no open drawer/);
  });
  it("close: closed on the server, or still open, or could not re-read", () => {
    expect(drawerAfterUncertain("close", none, "s1").text).toMatch(/closed/);
    expect(drawerAfterUncertain("close", open, "s1").text).toMatch(/still open/);
    expect(drawerAfterUncertain("close", { kind: "error", message: "x" }, "s1").text).toMatch(/could not be re-read/);
  });
  it("only database refusals count as decided", () => {
    expect(isDecided("note_required")).toBe(true);
    expect(isDecided("TypeError: Network request failed")).toBe(false);
    expect(isDecided("upstream request timeout")).toBe(false);
  });
});

describe("custom report period", () => {
  it.each([
    ["2026-12-01", "2026-12-10", null],
    ["2026-12-10", "2026-12-01", /before/],
    ["2026-02-30", "2026-03-01", /year-month-day/],
    ["2026-12-11", "2026-12-12", /future/],
    ["2026-09-01", "2026-12-10", /101 days/],
    ["2026-09-09", "2026-12-10", null],
  ])("%s → %s", (from, to, want) => {
    const r = checkRange(from, to, "2026-12-10");
    if (want === null) expect(r).toBeNull(); else expect(r).toMatch(want as RegExp);
  });
});

describe("sample usage report: computed from the period and the filter (review 10 Dec: 782 h for one court over 14 days)", () => {
  const now = new Date(Date.UTC(2026, 11, 10, 8, 0));
  const src = sampleSource({ now: () => now });
  const get = async (from: string, to: string, court?: string | null, sport?: string | null) => {
    const r = await src.usage(SAMPLE_CLUBS.busy, from, to, court, sport);
    if (r.kind !== "ok") throw new Error("usage");
    return r.value;
  };
  it("one court over 14 days: 14 × 16 h open, minus that court's closures; every breakdown adds up to the totals", async () => {
    const c = await src.club(SAMPLE_CLUBS.busy); if (c.kind !== "ok") throw new Error();
    const padel2 = c.value.courts.find((k) => k.name === "Padel 2")!;
    const u = await get("2026-11-27", "2026-12-10", padel2.id);
    expect(u.totals.available_min + u.totals.closed_min).toBe(14 * 16 * 60);        // 13,440 min = 224 h, not 782 h
    expect(u.courts.map((k) => k.court_id)).toEqual([padel2.id]);
    expect(u.days).toHaveLength(14);
    for (const k of ["booked_min", "available_min"] as const) {
      expect(u.days.reduce((n, d) => n + d[k], 0)).toBe(u.totals[k]);
      expect(u.courts.reduce((n, d) => n + d[k], 0)).toBe(u.totals[k]);
      expect(u.hours.reduce((n, d) => n + d[k], 0)).toBe(u.totals[k]);
    }
    expect(u.days.reduce((n, d) => n + d.bookings, 0)).toBe(u.totals.bookings);
  });
  it("the whole club = the sum of its courts; a sport = the sum of its courts; the period changes the totals", async () => {
    const whole = await get("2026-12-04", "2026-12-10");
    const c = await src.club(SAMPLE_CLUBS.busy); if (c.kind !== "ok") throw new Error();
    let booked = 0, avail = 0;
    for (const k of c.value.courts) { const u = await get("2026-12-04", "2026-12-10", k.id); booked += u.totals.booked_min; avail += u.totals.available_min; }
    expect([whole.totals.booked_min, whole.totals.available_min]).toEqual([booked, avail]);
    const padel = await get("2026-12-04", "2026-12-10", null, "padel");
    expect(padel.courts.every((k) => k.sport === "padel")).toBe(true);
    expect(padel.totals.booked_min).toBe(padel.courts.reduce((n, k) => n + k.booked_min, 0));
    expect((await get("2026-12-10", "2026-12-10")).totals.available_min + (await get("2026-12-10", "2026-12-10")).totals.closed_min).toBe(6 * 16 * 60);
  });
  it("another club's court is refused; 94 days is too long", async () => {
    expect((await src.usage(SAMPLE_CLUBS.busy, "2026-12-01", "2026-12-10", "not-a-court")).kind).toBe("error");
    expect((await src.usage(SAMPLE_CLUBS.busy, "2026-09-01", "2026-12-10")).kind).toBe("error");
  });
});

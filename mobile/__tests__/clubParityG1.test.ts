/**
 * G1 club parity (Aux, 24 Dec): cancel a checked-in booking with a reason, as the website does
 * (club_cancel_after_arrival, 0142: manager and owner; reason codes; request id replay; the database decides the money).
 */
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItem: (k: string) => mockStore.get(k) ?? null, setItem: jest.fn(), getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("expo-updates", () => ({ channel: null, reloadAsync: jest.fn() }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ARRIVED_CANCEL_NOTE, ARRIVED_CANCEL_REASONS, arrivedCancelRefusal, cancelOffer } from "../lib/desk/cancelRule";
import { sampleSource, SAMPLE_CLUBS } from "../lib/desk/sample";
import { serverSource } from "../lib/desk/source";

const AT = "2026-12-24T10:00:00Z";
const screenSrc = () => readFileSync(join(__dirname, "../app/desk/booking/[id].tsx"), "utf8");

describe("who is offered it", () => {
  it("checked in and not ended: manager and owner get the reasoned cancellation; a receptionist is asked to call one", () => {
    for (const r of ["manager", "owner"]) expect(cancelOffer(false, AT, r)).toEqual({ kind: "after_arrival" });
    expect(cancelOffer(false, AT, "receptionist")).toMatchObject({ kind: "checked_in", note: expect.stringMatching(/Ask a manager or the owner/) });
    // parity with the website (24 Dec): after the end, a checked-in booking is still offered the reasoned cancellation
    expect(cancelOffer(true, AT, "owner")).toEqual({ kind: "after_arrival" });
    expect(cancelOffer(true, AT, "receptionist")).toMatchObject({ kind: "checked_in" });
    expect(cancelOffer(true, null, "owner")).toEqual({ kind: "none" });
    expect(cancelOffer(false, null, "manager")).toEqual({ kind: "ordinary" });
  });
  it("the reasons are the database's codes, in the website's order and words", () => {
    const sql = readFileSync(join(__dirname, "../../supabase/migrations/0142_late_arrival.sql"), "utf8");
    const codes = /array\[([^\]]+)\]/.exec(sql.split("cancel_after_arrival_reason_codes()")[1])![1].match(/'([a-z_]+)'/g)!.map((s) => s.slice(1, -1));
    expect(ARRIVED_CANCEL_REASONS.map((r) => r.code)).toEqual(codes);
    const web = readFileSync(join(__dirname, "../../src/app/staff/[slug]/DayCalendar.tsx"), "utf8");
    for (const r of ARRIVED_CANCEL_REASONS) expect(web).toContain(`<option value="${r.code}">${r.label}</option>`);
    expect(web).toContain(ARRIVED_CANCEL_NOTE);
  });
});

describe("refusals: the contract's codes have words of their own; nothing is shown as done", () => {
  it.each(["not_arrived", "not_confirmed", "bad_cancel_reason", "request_required", "request_conflict", "forbidden", "not_found"])("%s", (code) => {
    const w = arrivedCancelRefusal(`ERROR: ${code}`);
    expect(w).toBeTruthy();
    expect(w).not.toMatch(/^Cancelled|Payment not found/);
  });
  it("an unknown answer gets no special words (the screen's general path)", () => {
    expect(arrivedCancelRefusal("Network request failed")).toBeNull();
    expect(arrivedCancelRefusal(undefined)).toBeNull();
  });
});

describe("the live call", () => {
  const fake = (answer: { data: unknown; error: { message: string } | null }) => {
    const calls: [string, unknown][] = [];
    return { calls, db: { rpc: (fn: string, args: unknown) => { calls.push([fn, args]); return Promise.resolve(answer); }, from: jest.fn() } as never };
  };
  it("names the function and parameters literally; maps replayed and refund_due_cents", async () => {
    const f = fake({ data: { booking: "b1", reason: "weather", replayed: true, refund_due_cents: 1500 }, error: null });
    const r = await serverSource(f.db).cancelAfterArrival("b1", "weather", "req-1");
    expect(f.calls).toEqual([["club_cancel_after_arrival", { p_booking: "b1", p_reason: "weather", p_request: "req-1" }]]);
    expect(r).toEqual({ kind: "ok", value: { replayed: true, refund_due_cents: 1500 }, origin: "server" });
  });
  it("an answer that doesn't name this booking is not a success", async () => {
    const r = await serverSource(fake({ data: { booking: "other" }, error: null }).db).cancelAfterArrival("b1", "weather", "req-1");
    expect(r.kind).toBe("error");
  });
  it("a refusal stays a refusal", async () => {
    const r = await serverSource(fake({ data: null, error: { message: "not_arrived" } }).db).cancelAfterArrival("b1", "weather", "req-1");
    expect(r).toEqual({ kind: "error", message: "not_arrived" });
  });
  it("is in the release requirements and the crash list (stage compatibility proves its signature)", () => {
    expect(readFileSync(join(__dirname, "../release/requirements.json"), "utf8")).toContain('"club_cancel_after_arrival"');
    expect(readFileSync(join(__dirname, "../lib/crash.ts"), "utf8")).toContain("club_cancel_after_arrival");
  });
});

describe("the sample behaves as the database does", () => {
  const setup = async (clubId: string) => {
    const now = new Date("2026-12-24T09:30:00Z");   // 11:30 in Beirut: a fixed hour, so the check never depends on when it runs
    const s = sampleSource({ now: () => now });
    const from = new Date(now.getTime() - 12 * 3600e3).toISOString(), to = new Date(now.getTime() + 12 * 3600e3).toISOString();
    const day = await s.day(clubId, from, to);
    if (day.kind !== "ok") throw new Error("no day");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(now);
    const rows = (day.value as unknown as { bookings: { id: string; status: string; start_at: string }[] }).bookings
      ?? (day.value as unknown as { id: string; status: string; start_at: string }[]);
    const b = rows.find((x) => x.status === "confirmed" && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(new Date(x.start_at)) === today);
    return { s, b };
  };
  it("not checked in → not_arrived; checked in → cancelled once, the same request replays, another reason with that id conflicts", async () => {
    const { s, b } = await setup(SAMPLE_CLUBS.busy);   // owner
    expect(b).toBeTruthy();
    if (!b) return;
    expect(await s.cancelAfterArrival(b.id, "weather", "r1")).toEqual({ kind: "error", message: "not_arrived" });
    expect((await s.arrive(b.id)).kind).toBe("ok");
    expect(await s.cancelAfterArrival(b.id, "nonsense", "r0")).toEqual({ kind: "error", message: "bad_cancel_reason" });
    expect((await s.cancelAfterArrival(b.id, "weather", "r2"))).toMatchObject({ kind: "ok", value: { replayed: false } });
    expect((await s.cancelAfterArrival(b.id, "weather", "r2"))).toMatchObject({ kind: "ok", value: { replayed: true } });
    expect(await s.cancelAfterArrival(b.id, "injury_or_emergency", "r2")).toEqual({ kind: "error", message: "request_conflict" });
    expect(await s.cancelAfterArrival(b.id, "injury_or_emergency", "r3")).toEqual({ kind: "error", message: "not_confirmed" });
  });
  it("a receptionist is refused (forbidden)", async () => {
    const { s, b } = await setup(SAMPLE_CLUBS.many);   // receptionist
    expect(b).toBeTruthy();
    if (!b) return;
    expect(await s.cancelAfterArrival(b.id, "weather", "r1")).toEqual({ kind: "error", message: "forbidden" });
  });
});

describe("the screen", () => {
  it("one request id per reason, kept after a lost answer; a confirmation with the warning before the call", () => {
    const src = screenSrc();
    expect(src).toContain("let req = arrivedReq.current.get(reason);");
    expect(src).toContain("if (!req) { req = Crypto.randomUUID(); arrivedReq.current.set(reason, req); }");
    expect(src).toMatch(/confirm\("Cancel after check-in\?",[\s\S]{0,200}owes nothing, and anything they paid is owed back[\s\S]{0,80}This can't be undone\./);
    expect(src).toMatch(/label="Confirm cancellation" disabled=\{!arrivedReason\}/);
  });
  it("offered only for kind 'after_arrival', inside the booking-actions block, only to a confirmed (live) booking, with no end condition of its own", () => {
    const src = screenSrc();
    for (const m of src.matchAll(/\{([^{}]*?)\? <Button variant="danger" label=\{arrivedCancel/g)) expect(m[1]).toMatch(/cancelRule\.kind === "after_arrival"/);
    const block = src.split('{live && offers(club.rank, "booking_actions") ? (')[1].split(") : null}\n      {ci.undoNoShow")[0];
    expect(block).toContain('testID="desk-cancel-arrived"');
    const line = block.split("\n").find((l) => l.includes('testID="desk-cancel-arrived"'))!;
    expect(line).not.toMatch(/ended/);
  });
});

describe("Arabic", () => {
  it("every new sentence is translated", () => {
    let ar!: typeof import("../lib/i18n");
    mockStore.set("matchslot.language.v1", "ar");
    jest.isolateModules(() => { ar = require("../lib/i18n"); });
    mockStore.delete("matchslot.language.v1");
    const all = ["Cancel after check-in…", "Close: keep the booking", "Confirm cancellation", "Cancel after check-in?", ARRIVED_CANCEL_NOTE,
      ...ARRIVED_CANCEL_REASONS.map((r) => r.label),
      "Court 1 · 10:00–11:00. Reason: Weather. The customer then owes nothing, and anything they paid is owed back (the owner hands it back). This can't be undone.",
      "Cancelled after check-in. The time is free again.", "Cancelled after check-in. The time is free again. Owed back to the customer: $15.00 (the owner hands it back).",
      ...["not_arrived", "not_confirmed", "bad_cancel_reason", "request_required", "request_conflict", "forbidden", "not_found"].map((k) => arrivedCancelRefusal(k)!)];
    for (const s of all) expect(ar.tr(s).replace(/\u2066[^\u2069]*\u2069/g, "")).not.toMatch(/[a-z]{3,}/);
  });
});

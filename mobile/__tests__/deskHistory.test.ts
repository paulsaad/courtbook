/** WS5/WS6 (pilot campaign): booking money history and voids (Main's draft 0152), sample and server mapping. */
jest.mock("@sentry/react-native", () => ({ init: jest.fn(), wrap: (c: unknown) => c, captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), setExtra: jest.fn(), setContext: jest.fn(), setTag: jest.fn(), nativeCrash: jest.fn() }));
jest.mock("expo-updates", () => ({ updateId: "upd-1" }));
jest.mock("expo-application", () => ({ applicationId: "app.matchslot.mobile.staging", nativeApplicationVersion: "0.9.0", nativeBuildVersion: "1" }));
import { LEDGER_PAGE, serverSource, type LedgerEntry, type RpcClient } from "../lib/desk/source";
import { entryWords, voidErrorText, attendanceLine } from "../lib/desk/history";
import { deskErrorText } from "../lib/desk/checkIn";

const E = (o: Partial<LedgerEntry>): LedgerEntry => ({ entry_id: 1, booking_id: "b", kind: "payment", method: "cash", amount_cents: 3000, recorded_at: "2026-12-14T15:00:00Z", actor_is_me: false,
  actor_name: null, reason: null, reverses_entry: null, reversed_by_entry: null, session_id: null, session_open: null, entry_rev: 1, ledger_rev: 1, can_void: false, ...o });

describe("server mapping", () => {
  it("ledger: page size, offset, totals and revision are the server's; bigint strings become numbers", async () => {
    const calls: unknown[] = [];
    const db = { rpc: (fn: string, a: unknown) => { calls.push([fn, a]); return Promise.resolve({ data: [{ ...E({}), entry_id: "7", amount_cents: "-3000", reverses_entry: "5", total_matches: "41", ledger_rev: 9 }], error: null }); } } as unknown as RpcClient;
    const r = await serverSource(db).ledger("b", 30);
    expect(calls).toEqual([["club_booking_ledger", { p_booking: "b", p_limit: LEDGER_PAGE, p_offset: 30 }]]);
    expect(r).toMatchObject({ kind: "ok", value: { total: 41, ledgerRev: 9, rows: [{ entry_id: 7, amount_cents: -3000, reverses_entry: 5 }] } });
  });
  it("void: a lost answer is networkLost (the screen re-reads; nothing is sent again); an odd answer too", async () => {
    const lost = { rpc: () => Promise.reject(new TypeError("Network request failed")) } as unknown as RpcClient;
    expect(await serverSource(lost).voidPayment(1, "x", "r")).toMatchObject({ kind: "error", networkLost: true });
    const odd = { rpc: () => Promise.resolve({ data: { what: 1 }, error: null }) } as unknown as RpcClient;
    expect(await serverSource(odd).voidPayment(1, "x", "r")).toMatchObject({ kind: "error", networkLost: true });
    const refused = { rpc: () => Promise.resolve({ data: null, error: { message: "already_voided" } }) } as unknown as RpcClient;
    const r = await serverSource(refused).voidPayment(1, "x", "r");
    expect(r).toMatchObject({ kind: "error", message: "already_voided" });
    expect((r as { networkLost?: boolean }).networkLost).toBeUndefined();
  });
});

describe("words", () => {
  it("a receptionist sees another's entry as 'another staff member'; a void and its payment point to each other", () => {
    const p = E({ entry_id: 5, reversed_by_entry: 7 }), v = E({ entry_id: 7, kind: "void", amount_cents: -3000, reverses_entry: 5, actor_is_me: true });
    expect(entryWords(p, [p, v], "Asia/Beirut")).toMatchObject({ title: "Payment · cash #5 · voided" });
    expect(entryWords(p, [p, v], "Asia/Beirut").detail).toMatch(/recorded by another staff member · voided at 17:00 \(entry #7\)/);
    expect(entryWords(v, [p, v], "Asia/Beirut").detail).toMatch(/recorded by you · voids entry #5/);
  });
  it("every void refusal has its own words; an unknown one says nothing changed", () => {
    for (const c of ["reason_required", "not_your_entry", "already_voided", "too_late_ask_owner", "session_closed_ask_owner", "refunded_ask_owner", "request_conflict"]) expect(voidErrorText(c)).not.toMatch(/refused the void/);
    expect(voidErrorText("boom")).toBe("The server refused the void. Nothing was changed.");
  });
  it("arrival lines name who registered, from the server", () => {
    expect(attendanceLine({ kind: "arrived", at: "2026-12-14T16:12:00Z", actor_is_me: false, actor_name: "Rana", late_minutes: 12, current: true }, "Asia/Beirut")).toBe("Arrived 18:12 (12 min after the start) · registered by Rana");
  });
  it("court_rebooked (Main's code) has its own words; the raw constraint stays neutral", () => {
    expect(deskErrorText("court_rebooked")).toMatch(/booked by someone else/);
    expect(deskErrorText('violates exclusion constraint "no_double_booking_court"')).toBe("That time on this court is already booked by someone else. Nothing was changed.");
  });
});

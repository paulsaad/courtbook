/** Pilot review items 5 and 8 (11 Dec): the day list's sections, words and names come from server answers. */
import { dayLines, payWords } from "../lib/desk/dayList";
import type { DeskBooking, MoneyRow } from "../lib/desk/types";
const T = Date.parse("2026-12-14T15:00:00Z");
const B = (id: string, startMin: number, dur: number, o: Partial<DeskBooking> = {}): DeskBooking =>
  ({ id, court_id: "k1", start_at: new Date(T + startMin * 60_000).toISOString(), end_at: new Date(T + (startMin + dur) * 60_000).toISOString(), status: "confirmed", guest_name: null, player_id: "p", ...o } as DeskBooking);
const M = (id: string, o: Partial<MoneyRow> = {}): MoneyRow => ({ booking_id: id, court: "1", start_at: "", end_at: "", status: "confirmed", source: "app", customer: "Rania Khoury", phone: null, played: false,
  price_cents: 3000, due_cents: 3000, paid_cents: 0, refunded_cents: 0, outstanding_cents: 3000, refund_due_cents: 0, paid_online: false, ledger_rev: 0, ...o });

describe("sections", () => {
  const list = [B("ended", -120, 60), B("now", -10, 60), B("next", 30, 60), B("cx", 60, 60, { status: "cancelled" })];
  it("in progress, next, ended, cancelled; a running booking with no arrival says so and is urgent", () => {
    const g = dayLines(list, new Map(), null, T, () => 0);
    expect([g.now, g.next, g.ended, g.cancelled].map((x) => x.map((l) => l.b.id))).toEqual([["now"], ["next"], ["ended"], ["cx"]]);
    expect(g.now[0]).toMatchObject({ arrival: "… not arrived yet", arrivalUrgent: true });
    const a = dayLines(list, new Map([["now", { booking_id: "now", arrived_at: "x", no_show_at: null, no_show_undo_until: null }]]), null, T, () => 0);
    expect(a.now[0].arrivalUrgent).toBe(false); expect(a.now[0].arrival).toMatch(/Arrived/);
  });
});

describe("names (item 8)", () => {
  it("the server's customer name for an app booking replaces 'App player'; a guest name stays; none read: 'App player'", () => {
    const money = new Map([["a", M("a")]]);
    const g = dayLines([B("a", 30, 60), B("g", 40, 60, { player_id: null, guest_name: "Sami" }), B("u", 50, 60)], new Map(), money, T, () => 0);
    expect(g.next.map((l) => [l.who, l.app])).toEqual([["Rania Khoury", true], ["Sami", false], ["App player", true]]);
  });
});

describe("payment words", () => {
  it.each([
    [M("x"), "owes $30"], [M("x", { paid_cents: 1000, outstanding_cents: 2000 }), "part paid · owes $20"], [M("x", { paid_cents: 3000, outstanding_cents: 0 }), "paid"],
    [M("x", { due_cents: 0, outstanding_cents: 0 }), "nothing due"], [M("x", { paid_online: true, outstanding_cents: 0 }), "paid online"],
    [M("x", { paid_cents: 3000, outstanding_cents: 0, refund_due_cents: 500 }), "refund due $5"], [undefined, "payment not read"],
  ])("%j → %s", (m, w) => expect(payWords(m as MoneyRow | undefined, "ok")).toBe(w));
  it("hidden for a role without money (nothing shown), never 'paid'", () => expect(payWords(M("x"), "hidden")).toBe(""));
  it("payments not read: every line says so", () => {
    const g = dayLines([B("a", 30, 60)], new Map(), null, T, () => 0, "unread");
    expect(g.next[0].pay).toBe("payment not read");
  });
});

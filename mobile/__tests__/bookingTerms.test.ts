/** Main M7 (26-27 Dec): the booking confirmation before Reserve shows the fee line, total, deadline date and refund rule. */
import { panelTerms } from "../lib/bookingTerms";
import ar from "../lib/i18n/ar.json";
import { makeTranslator } from "../lib/i18n";

const base = { fee: 0, feeClub: false, atDesk: true, cutoffHours: 6, start: "2027-01-03T18:00:00Z", timezone: "Asia/Beirut", now: Date.parse("2027-01-01T10:00:00Z") };

describe("panelTerms", () => {
  it("pay at the club with a price: no MatchSlot fee, total = court, deadline as a date in the club's time, nothing to refund", () => {
    const t = panelTerms({ ...base, price: 20 })!;
    expect(t.total).toBe(20);
    expect(t.parts).toEqual(["Court $20, paid at the club", "No MatchSlot fee"]);
    expect(t.deadline).toBe("Free cancellation until Sun 3 Jan, 14:00");   // 18:00Z − 6 h = 12:00Z = 14:00 Beirut
    expect(t.refund.join(" ")).toMatch(/nothing to refund/);
    expect([...t.parts, t.deadline, ...t.refund].join(" ")).not.toMatch(/\$1\b|\$0\b/);
  });
  it("pay at the club, price not set (quoted 0): no amount, no total, never $0", () => {
    const t = panelTerms({ ...base, price: 0 })!;
    expect(t.total).toBeNull();
    expect(t.parts[0]).toBe("Court price set by the club, paid at the club");
    expect(t.parts.join(" ")).not.toMatch(/\$0/);
  });
  it("fee club: the fee line, total = court + fee, the court's deadline, the fee refund rule", () => {
    const t = panelTerms({ ...base, atDesk: false, feeClub: true, fee: 1, price: 20, holdMinutes: 10 })!;
    expect(t.total).toBe(21);
    expect(t.parts).toEqual(["Court $20, paid at the club", "MatchSlot booking fee $1, paid in the app"]);
    expect(t.deadline).toBe("Court free to cancel until Sun 3 Jan, 14:00");
    expect(t.refund).toEqual(["The court is held for 10 minutes while you pay.", "The MatchSlot booking fee is not refunded if you cancel. It is refunded if the club cancels or your booking cannot be confirmed."]);
  });
  it("a $0 fee club is treated as pay at the club (the database takes no fee)", () => {
    const t = panelTerms({ ...base, atDesk: false, feeClub: true, fee: 0, price: 20 })!;
    expect(t.parts[1]).toBe("No MatchSlot fee");
    expect(t.total).toBe(20);
  });
  it("past the deadline: says so, never a date in the past", () => {
    const t = panelTerms({ ...base, price: 20, now: Date.parse("2027-01-03T13:00:00Z") })!;
    expect(t.deadline).toBe("Inside the cancellation cutoff");
  });
  it("no cutoff known: no deadline is invented", () => {
    expect(panelTerms({ ...base, price: 20, cutoffHours: null })!.deadline).toBeNull();
  });
  it("other modes keep their own line", () => {
    expect(panelTerms({ ...base, atDesk: false, price: 20 })).toBeNull();
  });
  it("every line has an Arabic translation", () => {
    const { translate } = makeTranslator(ar as Record<string, string>) as unknown as { translate: (s: string) => string };
    const all = [panelTerms({ ...base, price: 20 })!, panelTerms({ ...base, price: 0 })!, panelTerms({ ...base, atDesk: false, feeClub: true, fee: 1, price: 20 })!, panelTerms({ ...base, atDesk: false, feeClub: true, fee: 1, price: 20, holdMinutes: 10 })!,
      panelTerms({ ...base, price: 20, now: Date.parse("2027-01-03T13:00:00Z") })!];
    for (const t of all) for (const s of [...t.parts, t.deadline!, ...t.refund]) expect(translate(s).replace(/MatchSlot/g, "")).not.toMatch(/[A-Za-z]{2,}/);
  });
});

describe("Main M7 corrections (27 Dec)", () => {
  it("(b) Arabic hold sentence: indefinite plural for 3–10, singular for 11+, never «الدقائق»", () => {
    const { translate } = makeTranslator(ar as Record<string, string>) as unknown as { translate: (s: string) => string };
    const { agreeNumbers } = jest.requireActual("../lib/i18n/numbers") as { agreeNumbers: (s: string) => string };
    const tr = (x: string) => agreeNumbers(translate(x));   // as lib/i18n tr() does
    const hold = (n: number) => panelTerms({ ...base, atDesk: false, feeClub: true, fee: 1, price: 20, holdMinutes: n })!.refund[0];
    expect(tr(hold(10))).toContain("10 دقائق");
    expect(tr(hold(15))).toContain("15 دقيقة");
    expect(tr(hold(1))).toContain("دقيقة واحدة");
    for (const n of [1, 2, 5, 10, 15]) expect(tr(hold(n))).not.toMatch(/الدقائق|[A-Za-z]{2,}/);
  });
});

describe("Paul A3 (27 Dec night): what happens after the deadline", () => {
  it("before the deadline: 'After that, … owed to the club'; after it: the present tense; no cutoff: nothing", () => {
    expect(panelTerms({ ...base, price: 20 })!.late).toBe("After that, a cancellation or no-show is recorded as owed to the club.");
    expect(panelTerms({ ...base, price: 20, now: Date.parse("2027-01-03T13:00:00Z") })!.late).toBe("A cancellation or no-show is recorded as owed to the club.");
    expect(panelTerms({ ...base, price: 20, cutoffHours: null })!.late).toBeNull();
  });
  it("Arabic for both sentences", () => {
    const { translate } = makeTranslator(ar as Record<string, string>) as unknown as { translate: (s: string) => string };
    for (const n of [Date.parse("2027-01-01T10:00:00Z"), Date.parse("2027-01-03T13:00:00Z")]) expect(translate(panelTerms({ ...base, price: 20, now: n })!.late!)).not.toMatch(/[A-Za-z]{2,}/);
  });
});

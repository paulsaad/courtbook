import { DESK_STATUS_AVAILABLE, deskPaymentLine } from "../lib/deskPayment";

it("off by default: a desk booking only says what is due at the club, whatever the server sends", () => {
  expect(DESK_STATUS_AVAILABLE).toBe(false);
  expect(deskPaymentLine(30, { state: "paid", at: "2026-12-07T10:00:00Z" })).toEqual({ value: "$30 at the club", note: "Nothing was charged in the app" });
});
it("prototype on: paid / refunded / waived only from the club's record; unknown or missing never reads as paid", () => {
  expect(deskPaymentLine(30, { state: "paid", at: null }, true).value).toBe("$30 paid at the club");
  expect(deskPaymentLine(30, { state: "refunded", at: null }, true).value).toBe("$30 refunded by the club");
  expect(deskPaymentLine(30, null, true).value).toBe("$30 at the club");
  expect(deskPaymentLine(30, { state: "due", at: null }, true).value).toBe("$30 at the club");
  expect(deskPaymentLine(null, { state: "paid", at: null }, true).value).toBe("Paid at the club");
  expect(deskPaymentLine(0, undefined, true).value).toBe("At the club");   // never "$0"
});

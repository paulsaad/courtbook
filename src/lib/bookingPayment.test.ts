import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bookingStatusLine, paymentLine } from "./bookingPayment";

const AMOUNTS = { court: 30, fee: 1 };
const pay = (status: string, total_usd: number | null = 31) => ({ status, total_usd });

describe("booking page: payment line (website, as the app)", () => {
  it("'Paid' only for a payment the record says was paid (2 Dec: it was shown for every online-payment booking)", () => {
    expect(paymentLine(pay("paid"), AMOUNTS)).toEqual({ label: "Paid", value: "$31.00" });
    expect(paymentLine(pay("refund_due"), AMOUNTS)).toEqual({ label: "Paid", value: "$31.00", note: "Refund on its way" });
    expect(paymentLine(pay("refunded"), AMOUNTS)).toEqual({ label: "Refunded", value: "$31.00", note: "Refunded in full" });
    for (const s of ["pending", "failed", "expired", "something_new"]) expect(paymentLine(pay(s), AMOUNTS).label).not.toBe("Paid");
    expect(paymentLine(null, AMOUNTS)).toEqual({ label: "Payment", value: "No payment on record" });   // was "Paid $0.00"
  });
  it("pending, failed, expired and unknown say what the record says, no more", () => {
    expect(paymentLine(pay("pending"), AMOUNTS)).toEqual({ label: "Payment", value: "Waiting for payment", note: "$31.00 · not confirmed yet" });
    expect(paymentLine(pay("failed"), AMOUNTS)).toEqual({ label: "Payment", value: "Payment failed", note: "Payment not confirmed", danger: true });
    expect(paymentLine(pay("expired"), AMOUNTS)).toEqual({ label: "Payment", value: "Payment window expired", note: "The time to pay ran out", danger: true });
    expect(paymentLine(pay("something_new"), AMOUNTS)).toEqual({ label: "Payment", value: "Payment status unknown" });
    expect(paymentLine(pay("pending", null), AMOUNTS).note).toBe("$31.00 · not confirmed yet");   // no total: court + fee
  });
  it("a booking that is not confirmed is named as the app names it", () => {
    expect(bookingStatusLine("confirmed")).toBeNull();
    expect(bookingStatusLine("cancelled")).toBe("Cancelled");
    expect(bookingStatusLine("no_show")).toBe("Marked as a no-show");
    expect(bookingStatusLine("expired")).toBe("Not booked — the hold expired");
    expect(bookingStatusLine("pending")).toBe("Waiting for payment");
    expect(bookingStatusLine("something_new")).toBe("Check this booking");
  });
  it("same words as the app (mobile/lib/paymentStatus.ts, mobile/app/booking/[id].tsx, PendingReservation)", () => {
    const app = ["mobile/lib/paymentStatus.ts", "mobile/app/booking/[id].tsx", "mobile/components/PendingReservation.tsx"]
      .map((f) => readFileSync(f, "utf8")).join("\n");
    const words = ["No payment on record", "Refund on its way", "Refunded in full", "Waiting for payment", "not confirmed yet",
      "Payment failed", "Payment not confirmed", "Payment window expired", "The time to pay ran out", "Payment status unknown",
      "Cancelled", "Marked as a no-show", "Not booked — the hold expired", "Check this booking"];
    for (const w of words) expect(app.includes(w), w).toBe(true);
  });
  it("the booking page uses these, and no longer writes 'Paid' itself", () => {
    const page = readFileSync("src/app/bookings/[id]/page.tsx", "utf8");
    expect(page).toContain("paymentLine(");
    expect(page).toContain("bookingStatusLine(");
    expect(page).not.toMatch(/<span>Paid<\/span>/);
    expect(page).not.toMatch(/Status: \{b\.status/);
  });
});

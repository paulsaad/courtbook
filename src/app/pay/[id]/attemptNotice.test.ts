import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
import { attemptNotice } from "./PayPanel";

/** What the player reads after a fee attempt (M12.1). */
describe("attemptNotice", () => {
  it("nothing before any attempt, and nothing after a confirmed one", () => {
    expect(attemptNotice(null, 3)).toBeNull();
    expect(attemptNotice({ status: "succeeded", outcome: "confirmed" }, 2)).toBeNull();
  });
  it("a failed or expired attempt says how many tries are left", () => {
    expect(attemptNotice({ status: "failed", outcome: null, endReason: "provider_failed" }, 2)).toBe("That payment did not go through. You can try again (2 tries left).");
    expect(attemptNotice({ status: "expired", outcome: null }, 1)).toContain("(1 try left)");
    expect(attemptNotice({ status: "failed", outcome: null }, 0)).toContain("No tries left");
  });
  // 0109 (M12 review S3): only the provider's own refusal or expiry (or never sent) is "did not go through"
  it("CourtBook's own timeout, or no recorded reason: never 'did not go through'", () => {
    for (const a of [{ status: "expired", outcome: null, endReason: "unknown_timeout" }, { status: "expired", outcome: null }, { status: "failed", outcome: null, endReason: null }])
      expect(attemptNotice(a, 2)).toBe("We couldn't confirm that payment. If you were charged, the fee will be refunded. You can try again (2 tries left).");
    for (const r of ["provider_failed", "provider_expired", "abandoned"])
      expect(attemptNotice({ status: r === "provider_expired" ? "expired" : "failed", outcome: null, endReason: r }, 2)).toMatch(/^That payment did not go through/);
  });
  it("money we could not use is promised back in full", () => {
    for (const o of ["late", "duplicate", "wrong_amount", "wrong_currency"]) expect(attemptNotice({ status: "succeeded", outcome: o }, 1)).toContain("refunded in full");
  });
  it("an open attempt waits for the provider", () => expect(attemptNotice({ status: "open", outcome: null }, 2)).toContain("Waiting for the payment provider"));
  // §2 (7 Dec): once the hold is over no attempt can be made on it (start_payment_attempt: hold_expired). The page
  // must not offer "try again", and an attempt still unresolved can no longer confirm the booking (simulator S25–S27).
  it("after the hold ended: never 'try again'; an unresolved attempt is still being checked and would be refunded", () => {
    expect(attemptNotice({ status: "expired", outcome: null, endReason: "unknown_timeout" }, 2, true))
      .toBe("We couldn't confirm that payment. If you were charged, the fee will be refunded.");
    expect(attemptNotice({ status: "failed", outcome: null, endReason: "provider_failed" }, 2, true)).toBe("That payment did not go through.");
    for (const st of ["starting", "open"])
      expect(attemptNotice({ status: st, outcome: null }, 2, true)).toBe("We're still checking that payment with the provider. The hold has ended, so it can no longer confirm this booking: if the payment went through, the fee will be refunded.");
    expect(attemptNotice({ status: "succeeded", outcome: "late" }, 2, true)).toBe("We received a payment we could not use for this booking. It will be refunded in full.");
    for (const a of [{ status: "expired", outcome: null }, { status: "failed", outcome: null, endReason: "provider_failed" }, { status: "succeeded", outcome: "late" }])
      expect(attemptNotice(a, 2, true)).not.toMatch(/try again|tries left/);
  });
});

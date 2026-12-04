import { describe, expect, it } from "vitest";
import { cancellationLine } from "./cancellation";

describe("club Info cancellation line (W1)", () => {
  it("pay at the club: no refund wording, because nothing was paid through MatchSlot", () => {
    const l = cancellationLine("at_desk", 6);
    expect(l).toEqual({ label: "Cancellation", text: "Free until 6 h before. Nothing is paid through MatchSlot." });
    expect(l.text).not.toMatch(/refund/);
  });
  it("paid in the app (simulated or a real provider): the refund rule as before", () => {
    for (const mode of ["simulated", "whish", null])
      expect(cancellationLine(mode, 12)).toEqual({ label: "Free cancellation", text: "until 12 h before; no refund after" });
  });
  it("visual review 4 Dec: at a fee-online club only the court is free to cancel; the booking fee is not refunded", () => {
    const l = cancellationLine("fee_online", 6);
    expect(l.label).toBe("Cancellation");
    expect(l.text).toBe("The court is free to cancel until 6 h before. The MatchSlot booking fee is not refunded if you cancel.");
    expect(l.text).not.toMatch(/^Free/);
  });
});

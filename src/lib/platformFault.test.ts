import { describe, expect, it } from "vitest";
import { UNCERTAIN, bookingRef, faultError, faultResult, noteOk } from "./platformFault";

const ID = "3f2a1c9e-7b4d-4e21-9a0b-5c6d7e8f9a01";

describe("platform-fault admin action: input", () => {
  it("takes a bare booking id or a booking link", () => {
    expect(bookingRef(ID)).toBe(ID);
    expect(bookingRef(`  ${ID.toUpperCase()} `)).toBe(ID);
    expect(bookingRef(`https://staging.matchslot.app/bookings/${ID}`)).toBe(ID);
    expect(bookingRef(`https://matchslot.app/bookings/${ID}?new=1`)).toBe(ID);
  });
  it("refuses anything else, never guessing an id out of other text", () => {
    expect(bookingRef("")).toBeNull();
    expect(bookingRef("booking 12")).toBeNull();
    expect(bookingRef(`https://matchslot.app/matches/${ID}`)).toBeNull();
    expect(bookingRef(`refund ${ID} please`)).toBeNull();
  });
  it("needs a reason of 3 to 300 characters", () => {
    expect(noteOk("  ")).toBe(false);
    expect(noteOk("ab")).toBe(false);
    expect(noteOk("Double booking caused by our outage")).toBe(true);
    expect(noteOk("x".repeat(301))).toBe(false);
  });
});

describe("platform-fault admin action: answers", () => {
  it("words each refusal; nothing changed", () => {
    expect(faultError("already_decided").text).toMatch(/already recorded/);
    expect(faultError('P0001: not_eligible').text).toMatch(/confirmed or cancelled/);
    expect(faultError("nothing_to_refund").text).toMatch(/nothing to refund/);
    expect(faultError("note_required").uncertain).toBe(false);
  });
  it("anything else is uncertain: reload and check before retrying", () => {
    expect(faultError("Failed to fetch")).toEqual({ text: UNCERTAIN, uncertain: true });
    expect(faultError(undefined).uncertain).toBe(true);
  });
  it("says what happened", () => {
    expect(faultResult({ cancelled_now: true, refund_owed: true })).toMatch(/is cancelled.*owed back/);
    expect(faultResult({ cancelled_now: false, refund_owed: true })).toMatch(/already cancelled.*owed back/);
    expect(faultResult({ cancelled_now: true, refund_owed: false })).toMatch(/nothing is owed back/);
  });
});

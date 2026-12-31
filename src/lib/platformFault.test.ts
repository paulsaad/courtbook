import { describe, expect, it } from "vitest";
import { UNCERTAIN, bookingRef, eligible, faultError, faultResult, feeText, noteOk } from "./platformFault";

const ID = "3f2a1c9e-7b4d-4e21-9a0b-5c6d7e8f9a01";

const ID2 = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e";
describe("platform-fault admin action: input", () => {
  it("takes a bare booking id", () => {
    expect(bookingRef(ID)).toBe(ID);
    expect(bookingRef(`  ${ID.toUpperCase()} `)).toBe(ID);
  });
  it("takes a link to a booking on our own addresses, the id from the path only", () => {
    expect(bookingRef(`https://staging.matchslot.app/bookings/${ID}`)).toBe(ID);
    expect(bookingRef(`https://matchslot.app/bookings/${ID}/`)).toBe(ID);
    expect(bookingRef(`https://matchslot.app/bookings/${ID}?new=1#pay`)).toBe(ID);
    expect(bookingRef(`https://preview.example.vercel.app/bookings/${ID}`, ["https://preview.example.vercel.app"])).toBe(ID);
  });
  it("several UUIDs: only the booking path's own id, never another one", () => {
    expect(bookingRef(`https://matchslot.app/bookings/${ID}?ref=${ID2}`)).toBe(ID);
    expect(bookingRef(`https://matchslot.app/bookings/${ID}#${ID2}`)).toBe(ID);
    expect(bookingRef(`https://matchslot.app/matches/${ID2}?booking=/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`https://matchslot.app/bookings/${ID}/${ID2}`)).toBeNull();
    expect(bookingRef(`https://matchslot.app/x/bookings/${ID}`)).toBeNull();
  });
  it("malformed paths and ids are refused", () => {
    expect(bookingRef(`https://matchslot.app/bookings/`)).toBeNull();
    expect(bookingRef(`https://matchslot.app/bookings/${ID.slice(0, 35)}`)).toBeNull();
    expect(bookingRef(`https://matchslot.app/bookings/${ID}x`)).toBeNull();
    expect(bookingRef(`https://matchslot.app/bookings/%20${ID}`)).toBeNull();
    expect(bookingRef(`${ID}${ID2}`)).toBeNull();
    expect(bookingRef(`/bookings/${ID}`)).toBeNull();
  });
  it("other addresses are refused, whatever the path", () => {
    expect(bookingRef(`https://evil.example/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`http://matchslot.app/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`https://matchslot.app.evil.example/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`https://user@matchslot.app/bookings/${ID}`)).toBeNull();
  });
  it("ports, protocols, encodings and misleading forms", () => {
    expect(bookingRef(`https://matchslot.app:443/bookings/${ID}`)).toBe(ID);          // the default port is the same origin
    expect(bookingRef(`https://matchslot.app:8443/bookings/${ID}`)).toBeNull();       // another port is another origin
    expect(bookingRef(`ftp://matchslot.app/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`javascript:alert(1)//matchslot.app/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`data:text/html,https://matchslot.app/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`https://matchslot.app/bookings%2F${ID}`)).toBeNull();           // an encoded slash is not a path
    expect(bookingRef(`https://matchslot.app/bookings/%33${ID.slice(1)}`)).toBeNull(); // an encoded id character
    expect(bookingRef(`https://matchslot.app/bookings/${ID}%2F${ID2}`)).toBeNull();
    expect(bookingRef(`https://matchslot.app/club/x/../../bookings/${ID}`)).toBe(ID);  // dot segments resolve to the booking path
    expect(bookingRef(`https://matchslot.app/bookings/${ID2}/../${ID}`)).toBe(ID);     // …and only to the resolved path's id
    expect(bookingRef(`https://MATCHSLOT.APP/bookings/${ID}`)).toBe(ID);               // host case is not significant
    expect(bookingRef(`https://matchslot.app@evil.example/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`https://evil.example\\@matchslot.app/bookings/${ID}`)).toBeNull();
    expect(bookingRef(`  https://staging.matchslot.app/bookings/${ID}  `)).toBe(ID);
  });
  it("refuses anything else, never guessing an id out of other text", () => {
    expect(bookingRef("")).toBeNull();
    expect(bookingRef("booking 12")).toBeNull();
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

describe("platform-fault admin action: the fee line", () => {
  it("from the fee charges, per currency", () => {
    expect(feeText({ fee_usd: 1, payments: [{ kind: "fee_only", status: "paid", fee_charges: [{ amount: "1.00", currency: "USD", disposition: "kept" }] }] })).toBe("1.00 USD kept");
    expect(feeText({ fee_usd: 1, payments: [{ kind: "fee_only", status: "paid", fee_charges: [
      { amount: 1, currency: "USD", disposition: "refund_due" }, { amount: 90000, currency: "LBP", disposition: "refunded" }] }] })).toBe("1.00 USD owed back; 90000.00 LBP refunded");
  });
  it("no charge online: says so, never 'paid'", () => {
    expect(feeText({ fee_usd: 1, payments: [] })).toMatch(/No MatchSlot fee was charged online/);
    expect(feeText({ fee_usd: 0, payments: null })).toBe("No MatchSlot fee");
  });
  it("only confirmed or cancelled bookings are eligible", () => {
    expect(eligible("confirmed") && eligible("cancelled")).toBe(true);
    expect(eligible("pending") || eligible("expired")).toBe(false);
  });
});

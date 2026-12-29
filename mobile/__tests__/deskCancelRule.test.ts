import * as fs from "node:fs";
import * as path from "node:path";
import { cancelOffer } from "../lib/desk/cancelRule";
import { ERRORS } from "@shared/types";

describe("E3 (Paul, 12 Dec; #441): a checked-in booking has no ordinary cancellation on the phone", () => {
  it("not checked in and not ended: the ordinary cancellation; not checked in and ended: none; checked in and ended: the reasoned one, as on the website (24 Dec)", () => {
    expect(cancelOffer(false, null, "reception")).toEqual({ kind: "ordinary" });
    expect(cancelOffer(true, null, "owner")).toEqual({ kind: "none" });
    expect(cancelOffer(true, "2026-12-12T10:00:00Z", "owner")).toEqual({ kind: "after_arrival" });
  });
  it("checked in: no ordinary cancel button; receptionist asked to call a manager or the owner; manager/owner get the reasoned cancellation (G1, 24 Dec)", () => {
    const r = cancelOffer(false, "2026-12-12T10:00:00Z", "reception");
    expect(r).toMatchObject({ kind: "checked_in" });
    expect((r as { note: string }).note).toMatch(/Ask a manager or the owner/);
    for (const rank of ["manager", "owner"]) expect(cancelOffer(false, "2026-12-12T10:00:00Z", rank)).toEqual({ kind: "after_arrival" });
  });
  it("the screen shows the ordinary cancel buttons only for kind 'ordinary', and the server's refusal has the shared sentence", () => {
    const src = fs.readFileSync(path.join(__dirname, "../app/desk/booking/[id].tsx"), "utf8");
    expect(src.match(/label="Cancel: the (guest|club) cancelled"/g)).toHaveLength(2);
    for (const m of src.matchAll(/\{([^{}]*?)\? <Button variant="danger" label="Cancel: the/g)) expect(m[1]).toMatch(/cancelRule\.kind === "ordinary"/);
    expect(ERRORS.arrived_cancel_needs_reason).toMatch(/checked in/);
  });
});

describe("P1 (Paul, 12 Dec; #441): free-text fields that become club records say 'no customer names'", () => {
  const read = (f: string) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  it.each([
    ["app/desk/hours.tsx", 2], ["components/desk/BookingHistory.tsx", 1], ["app/desk/close.tsx", 1], ["app/desk/money.tsx", 1],
  ])("%s: %i placeholder(s) with the hint", (f, n) => {
    expect((read(f).match(/placeholder=(?:"|\{tr\(")[^"]*no customer names[^"]*"/g) ?? []).length).toBe(n);
  });
});

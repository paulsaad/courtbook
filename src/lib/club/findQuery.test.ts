import { describe, expect, it } from "vitest";
import { findSearchable } from "./findQuery";

describe("findSearchable (R1, the same rule as club_find_bookings)", () => {
  it("a phone needs 3 digits, whatever the punctuation", () => {
    expect(findSearchable("55")).toBe(false);
    expect(findSearchable(" +9 ")).toBe(false);
    expect(findSearchable("555")).toBe(true);
    // WS4 (0.9.0, draft 0151): the country code is not digits that matter (was true before 0151: 961 counted)
    expect(findSearchable("+961 70")).toBe(false);
    expect(findSearchable("+961 70 1")).toBe(true);
    expect(findSearchable("٠٣ ١")).toBe(false);
    expect(findSearchable("٠٣ ١٢٣")).toBe(true);
  });
  it("a name needs 2 characters", () => {
    expect(findSearchable("r")).toBe(false);
    expect(findSearchable(" ra ")).toBe(true);
    expect(findSearchable("")).toBe(false);
  });
});

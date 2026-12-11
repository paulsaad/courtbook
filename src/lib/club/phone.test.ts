import { describe, expect, it } from "vitest";
import vectors from "../../../supabase/tests/club090/phone_vectors.json";
import { looksLikePhone, phoneDigits, phoneQuery } from "./phone";

describe("phone numbers as the desk writes them (same vectors as the database's phone_digits / phone_query)", () => {
  it.each(vectors.digits as [string, string][])("stored %j → %j", (input, want) => expect(phoneDigits(input)).toBe(want));
  it.each(vectors.query as [string, string][])("typed %j → %j", (input, want) => expect(phoneQuery(input)).toBe(want));
  it("tells a phone from a name in any digit script", () => {
    expect(looksLikePhone("٠٣ ١٢٣")).toBe(true);
    expect(looksLikePhone("+961 3")).toBe(true);
    expect(looksLikePhone("Rami 03")).toBe(false);
    expect(looksLikePhone("رامي")).toBe(false);
  });
});

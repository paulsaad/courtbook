import { beirutAt, beirutDay, beirutHM, beirutDateOf } from "../e2e/beirut";
it("winter +02:00, summer +03:00, DST days, midnight, month and year ends", () => {
  expect(beirutAt("2026-12-14", 10).toISOString()).toBe("2026-12-14T08:00:00.000Z");
  expect(beirutAt("2027-07-15", 10).toISOString()).toBe("2027-07-15T07:00:00.000Z");
  expect(beirutAt("2027-03-28", 0).toISOString()).toBe("2027-03-27T22:00:00.000Z");   // 00:00 skipped -> 01:00 (+3) = 22:00Z
  expect(beirutAt("2027-03-28", 2).toISOString()).toBe("2027-03-27T23:00:00.000Z");
  expect(beirutAt("2027-10-31", 12).toISOString()).toBe("2027-10-31T10:00:00.000Z");
  expect(beirutHM(new Date("2027-07-15T20:30:00Z"))).toBe("23:30");
  expect(beirutDateOf(new Date("2027-07-15T21:30:00Z"))).toBe("2027-07-16");          // summer: 00:30 next day
  expect(beirutDateOf(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");          // year end
  expect(beirutDateOf(new Date("2027-01-31T21:59:00Z"))).toBe("2027-01-31");
  expect(beirutDay(0, Date.parse("2027-07-15T21:30:00Z"))).toBe("2027-07-16");
  expect(beirutDay(1, Date.parse("2026-12-31T21:30:00Z"))).toBe("2027-01-01");
});

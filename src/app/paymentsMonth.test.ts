import { describe, expect, it, vi } from "vitest";
import { todayIn } from "@/lib/time";

// WS6/WS10 (16 Dec): the payments pages open on the BEIRUT month. Between 00:00 and 02:00 Beirut on the 1st (22:00–24:00
// UTC the evening before) the UTC month is still the previous one; the page used it.
describe("the payments pages' default month", () => {
  it("is the Beirut month at 00:30 Beirut on 1 January (22:30 UTC on 31 December)", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-31T22:30:00Z"));
    expect(new Date().toISOString().slice(0, 7)).toBe("2026-12");   // the old default: the month before
    expect(todayIn("Asia/Beirut").slice(0, 7)).toBe("2027-01");     // the new default
    vi.useRealTimers();
  });
  it("both pages use the Beirut month (source check)", async () => {
    const fs = await import("node:fs");
    for (const p of ["src/app/staff/[slug]/payments/page.tsx", "src/app/admin/payments/page.tsx"]) {
      const s = fs.readFileSync(p, "utf8");
      expect(s).toContain('todayIn("Asia/Beirut").slice(0, 7)');
      expect(s).not.toContain("new Date().toISOString().slice(0, 7)");
    }
  });
});

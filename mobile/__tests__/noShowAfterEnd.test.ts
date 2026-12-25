/** A7-1 (25 Dec): an ended booking without check-in keeps the no-show procedure, as on the website and in 0139. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkInActions } from "../lib/desk/checkIn";
import { cancelOffer } from "../lib/desk/cancelRule";

const NOW = Date.parse("2026-12-25T12:00:00Z");
const b = (startH: number, endH: number, status = "confirmed") => ({ status, start_at: new Date(NOW + startH * 3600e3).toISOString(), end_at: new Date(NOW + endH * 3600e3).toISOString() }) as never;

it("ended, not checked in: no-show offered (same day and an earlier day); no cancel, no move", () => {
  expect(checkInActions(b(-3, -2), undefined, true, NOW).noShow).toBe(true);
  expect(checkInActions(b(-27, -26), undefined, false, NOW).noShow).toBe(true);
  expect(cancelOffer(true, null, "owner")).toEqual({ kind: "none" });
});
it("unchanged: not started → no; checked in → no; not confirmed → no", () => {
  expect(checkInActions(b(1, 2), undefined, true, NOW).noShow).toBe(false);
  expect(checkInActions(b(-3, -2), { booking_id: "x", arrived_at: new Date(NOW - 3 * 3600e3).toISOString(), no_show_at: null, no_show_undo_until: null } as never, true, NOW).noShow).toBe(false);
  expect(checkInActions(b(-3, -2, "cancelled"), undefined, true, NOW).noShow).toBe(false);
});
it("the website and the server agree (no end condition)", () => {
  const web = readFileSync(join(__dirname, "../../src/app/staff/[slug]/DayCalendar.tsx"), "utf8");
  expect(web).toContain("{started && !(desk?.mark?.arrived_at) && <button disabled={busy} onClick={onNoShow}");
  const { readdirSync } = require("node:fs") as typeof import("node:fs");
  const dir = join(__dirname, "../../supabase/migrations");
  const defs = readdirSync(dir).filter((f) => readFileSync(join(dir, f), "utf8").includes("create or replace function mark_no_show("));
  expect(defs.sort().at(-1)).toBe("0139_club_desk.sql");   // 0139 is the latest definition (0002 and 0014 are older)
  const sql = readFileSync(join(dir, "0139_club_desk.sql"), "utf8");
  const fn = sql.slice(sql.indexOf("create or replace function mark_no_show("), sql.indexOf("$$;", sql.indexOf("create or replace function mark_no_show(")));
  expect(fn).toContain("if b.start_at > now() then raise exception 'not_started'");
  expect(fn).not.toMatch(/end_at/);
});

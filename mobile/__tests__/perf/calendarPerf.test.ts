/** WS9 measurement (not a gate): building the calendar's cells for a club with many courts and a busy day. */
import { courtDay } from "../../lib/desk/calendar";
const club = { id: "c", name: "C", timezone: "Asia/Beirut", open_time: "07:00:00", close_time: "24:00:00", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 6, payment_mode: "at_desk" } as never;
it("30 courts × 17 hours, 400 bookings, 60 blocks", () => {
  const courts = Array.from({ length: 30 }, (_, i) => ({ id: `k${i}`, name: `Court ${i}`, sport: "padel" }));
  const base = Date.parse("2026-12-10T05:00:00Z");
  const bookings = Array.from({ length: 400 }, (_, i) => ({ id: `b${i}`, court_id: `k${i % 30}`, start_at: new Date(base + Math.floor(i / 30) * 3600_000).toISOString(), end_at: new Date(base + (Math.floor(i / 30) + 1) * 3600_000).toISOString(), status: "confirmed", source: "app", player_id: null, guest_name: "G", price_usd: 40, hold_expires_at: null })) as never[];
  const blocks = Array.from({ length: 60 }, (_, i) => ({ id: `x${i}`, court_id: `k${i % 30}`, start_at: new Date(base + 15 * 3600_000).toISOString(), end_at: new Date(base + 16 * 3600_000).toISOString(), reason: "r" })) as never[];
  const t0 = performance.now(); let n = 0;
  for (let r = 0; r < 20; r++) for (const k of courts) n += courtDay(club, k as never, bookings, blocks, 600).length;
  const per = (performance.now() - t0) / 20;
  console.log(`calendar cells: ${per.toFixed(1)} ms per full render (${n / 20} cells)`);
  expect(n).toBeGreaterThan(0);
});
import { dateIn, timeIn } from "../../lib/desk/format";
it("a Find page of 30 rows: 3 date/time words each", () => {
  const t0 = performance.now();
  for (let r = 0; r < 100; r++) for (let i = 0; i < 30; i++) { const iso = new Date(Date.parse("2026-12-10T05:00:00Z") + i * 3600_000).toISOString(); dateIn(iso, "Asia/Beirut"); timeIn(iso, "Asia/Beirut"); timeIn(iso, "Asia/Beirut"); }
  console.log(`find page words: ${((performance.now() - t0) / 100).toFixed(2)} ms per page`);
});
import { debounceTerms, findSearchable } from "../../lib/desk/find";
it("Find: requests while typing 'fares khoury' at 120 ms a key, before and after the 300 ms pause", () => {
  const word = "fares khoury";
  const events = [...word].map((_, i) => ({ at: i * 120, text: word.slice(0, i + 1) }));
  const before = events.map((e) => e.text.trim()).filter((t, i, a) => findSearchable(t) && t !== a[i - 1]).length * 2;   // find + customers per change
  const after = debounceTerms(events).filter(findSearchable).length * 2;
  console.log(`find requests typing '${word}': before ${before}, after ${after}`);
  expect(after).toBeLessThan(before);
  expect(after).toBe(2);
});

it("WS40 matrix: courts × bookings, ms per full calendar render (Node, minimum of 5 runs)", () => {
  const out: string[] = [];
  for (const nc of [2, 8, 20, 30]) for (const nb of [50, 200, 400]) {
    const courts = Array.from({ length: nc }, (_, i) => ({ id: `k${i}`, name: `Court ${i}`, sport: "padel" }));
    const base = Date.parse("2026-12-10T05:00:00Z");
    const bookings = Array.from({ length: nb }, (_, i) => ({ id: `b${i}`, court_id: `k${i % nc}`, start_at: new Date(base + (Math.floor(i / nc) % 17) * 3600_000).toISOString(),
      end_at: new Date(base + ((Math.floor(i / nc) % 17) + 1) * 3600_000).toISOString(), status: "confirmed", source: "app", player_id: null, guest_name: "G", price_usd: 40, hold_expires_at: null })) as never[];
    let best = Infinity;
    for (let r = 0; r < 5; r++) {
      const t0 = process.hrtime.bigint(); for (let x = 0; x < 20; x++) for (const k of courts) courtDay(club, k as never, bookings, [], 600);
      best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6 / 20);
    }
    out.push(`${nc} courts / ${nb} bookings: ${best.toFixed(2)} ms`);
  }
  console.log(out.join("\n"));
});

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

// WS21 (pilot campaign): the new pilot computations, computer measurements (Node; a phone is slower — device checklist)
import { arrivals } from "../../lib/desk/dayStatus";
import { atMinute, minuteOf } from "../../lib/desk/format";
import { entryWords } from "../../lib/desk/history";
it("WS21: arrivals over 400 bookings, wall-clock conversions, 200 ledger lines (ms, minimum of 5 runs)", () => {
  const base = Date.parse("2026-12-10T05:00:00Z"), now = base + 9 * 3600_000;
  const bookings = Array.from({ length: 400 }, (_, i) => ({ id: `b${i}`, court_id: `k${i % 30}`, start_at: new Date(base + (i % 17) * 3600_000).toISOString(), end_at: new Date(base + ((i % 17) + 1) * 3600_000).toISOString(), status: "confirmed", guest_name: "G", player_id: null })) as never[];
  const marks = bookings.slice(0, 200).map((b: { id: string }) => ({ booking_id: b.id, arrived_at: "x", no_show_at: null, no_show_undo_until: null }));
  const best = (f: () => void) => { let m = Infinity; for (let r = 0; r < 5; r++) { const t = process.hrtime.bigint(); f(); m = Math.min(m, Number(process.hrtime.bigint() - t) / 1e6); } return m; };
  const a = best(() => arrivals(bookings, marks, now));
  const w = best(() => { for (let i = 0; i < 100; i++) { const t = atMinute("2026-12-14", 480 + i * 5, "Asia/Beirut"); minuteOf(t.toISOString(), "2026-12-14", "Asia/Beirut"); } });
  const entries = Array.from({ length: 200 }, (_, i) => ({ entry_id: i, booking_id: "b", kind: i % 5 ? "payment" : "void", method: "cash", amount_cents: 1000, recorded_at: new Date(base + i * 60_000).toISOString(), actor_is_me: false,
    actor_name: null, reason: null, reverses_entry: i % 5 ? null : i - 1, reversed_by_entry: null, session_id: null, session_open: null, entry_rev: i, ledger_rev: 200, can_void: false }));
  const h = best(() => { for (const e of entries) entryWords(e, entries, "Asia/Beirut"); });
  console.log(`WS21: arrivals(400) ${a.toFixed(2)} ms; 100 tap→instant→minute conversions ${w.toFixed(2)} ms; 200 ledger lines ${h.toFixed(2)} ms`);
  expect(a + w + h).toBeGreaterThan(0);
});

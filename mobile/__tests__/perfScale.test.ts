/**
 * Round 2, WS9 (16 Dec): CPU cost of the app's own data work at pilot-plus scale, measured (not estimated) in this
 * workspace's Node (2 cores, shared with the endurance run — absolute numbers are upper bounds; a phone's JS engine is
 * slower, so the ratios and growth matter more than the milliseconds). Each figure: median of 15 runs after 3 warm-ups.
 * Writes /tmp/campaign/r2/WS9-perf.json. Budgets are generous ceilings that catch an accidental quadratic step.
 */
import { mergeMessages, chatRows, readChat, type ChatMessage } from "../lib/chat";
import { courtDay, summarise } from "../lib/desk/calendar";
import type { DeskBooking, DeskBlock, DeskClub, DeskCourt } from "../lib/desk/types";

jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("no server"); } } }));

const out: Record<string, unknown> = {};
afterAll(() => { const fs = require("node:fs") as typeof import("node:fs"); fs.mkdirSync("/tmp/campaign/r2", { recursive: true }); fs.writeFileSync("/tmp/campaign/r2/WS9-perf.json", JSON.stringify(out, null, 1)); });
function median(f: () => unknown): number {
  for (let i = 0; i < 3; i++) f();
  const t: number[] = [];
  for (let i = 0; i < 15; i++) { const a = performance.now(); f(); t.push(performance.now() - a); }
  return Math.round(t.sort((x, y) => x - y)[7] * 100) / 100;
}
const msgs = (n: number, from = 1): ChatMessage[] => Array.from({ length: n }, (_, i) => ({
  id: `m${from + i}`, seq: from + i, body: `message ${from + i} with some ordinary length text`, profile_id: `p${i % 4}`,
  author: `Player ${i % 4}`, created_at: new Date(Date.UTC(2026, 11, 1) + (from + i) * 60_000).toISOString(), deleted: false,
}) as unknown as ChatMessage);

describe("WS9 chat at scale", () => {
  for (const n of [200, 1000, 1230, 5000]) it(`${n} messages: merge a poll of 20 new, build the rows`, () => {
    const shown = msgs(n), poll = msgs(20, n + 1) as never[];
    const merge = median(() => mergeMessages(shown, poll, false));
    const rows = median(() => chatRows(shown, "Asia/Beirut", new Date(Date.UTC(2026, 11, 20))));
    out[`chat_${n}`] = { mergeMs: merge, rowsMs: rows };
    expect(merge).toBeLessThan(n * 0.02 + 5);       // linear-ish ceiling
    expect(rows).toBeLessThan(n * 0.05 + 10);
  });
  it("a full reload of a 1,230-message thread reads 5 pages (1,000 shown) — call count, not time", async () => {
    let calls = 0;
    const rpc = async (_fn: string, a: Record<string, unknown>) => {
      calls++;
      const before = (a.p_before_seq as number | null) ?? 1231;
      const page = Array.from({ length: Math.min(200, before - 1) }, (_, i) => before - 200 + i).filter((s) => s >= 1)
        .map((s) => ({ id: `m${s}`, seq: s, body: "x", profile_id: "p", author: "A", created_at: new Date(Date.UTC(2026, 11, 1) + s * 60_000).toISOString(), deleted: false }));
      return { data: page, error: null };
    };
    const d = await readChat("g", undefined, Date.now(), rpc as never);
    out.chat_full_reload_1230 = { calls, shown: d.messages.length };
    expect(calls).toBe(5);
    expect(d.messages.length).toBe(1000);
  });
});

describe("WS9 desk calendar at scale", () => {
  const club = { id: "c", timezone: "Asia/Beirut", open_time: "07:00", close_time: "23:00", slot_minutes: 30 } as unknown as DeskClub;
  for (const perCourt of [10, 30, 60]) it(`12 courts × ${perCourt} bookings: every court's cells and summary`, () => {
    const courts = Array.from({ length: 12 }, (_, i) => ({ id: `k${i}`, name: `Court ${i + 1}`, sport: "padel" }) as unknown as DeskCourt);
    const base = Date.UTC(2026, 11, 20, 5, 0);          // 07:00 Beirut
    const bookings: DeskBooking[] = courts.flatMap((c) => Array.from({ length: perCourt }, (_, j) => {
      const step = Math.floor((16 * 60) / perCourt);
      return { id: `${c.id}-${j}`, court_id: c.id, player_id: null, guest_name: "G", guest_phone: null,
        start_at: new Date(base + j * step * 60_000).toISOString(), end_at: new Date(base + (j * step + Math.max(15, step)) * 60_000).toISOString(),
        status: "confirmed", source: "desk", price_usd: 20, fee_usd: 0, hold_expires_at: null } as unknown as DeskBooking;
    }));
    const blocks: DeskBlock[] = [];
    const ms = median(() => { for (const c of courts) summarise(courtDay(club, c, bookings.filter((b) => b.court_id === c.id), blocks, 600), c, 600); });
    out[`desk_12x${perCourt}`] = { allCourtsMs: ms, bookings: bookings.length };
    expect(ms).toBeLessThan(250);
  });
});

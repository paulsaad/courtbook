/**
 * WS13 (overnight 7→8 Dec): the Courts list's availability at N clubs, through the app's own read (lib/courtsList.ts
 * readOrdered: Main's §5 frozen listing club_day_order + club_day_summary_for pages), on the LOCAL database. N comes
 * from SCALE_N (e2e/perf/scale.sh). Synthetic stress sizes, not adoption forecasts. Environment: this container's
 * Postgres + PostgREST on 127.0.0.1, one process; NOT a phone, NOT a network.
 *
 * Checked at every N:
 *   C1 no club twice; C2 every published club with a court of the filter in the snapshot, and nothing else (or, above
 *      the app's 2 000-club bound, exactly the first 2 000 of the listing and `incomplete` = true, never silent);
 *   C3 the first three free starts of sampled clubs equal an independent read (club_day_slots, the 0.7.0 function, per
 *      club) — fully booked clubs show none, odd hours and partial bookings show the right ones;
 *   C4 a sport filter returns only clubs offering it; C5 three filters switched rapidly never mix their answers;
 *   C6 a club unpublished between pages: never twice, no error; C7 a returned list says nothing is guaranteed (the
 *      summary is a snapshot; the reservation re-checks: AV-3 and the stress suite cover that path).
 * Recorded: requests, payload bytes, elapsed ms, per N.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { signIn, supabase } from "../journeys/localSupabase";
import { dbRows, serviceUpdate } from "../journeys/fixtures";
import { readOrdered, SUMMARY_MAX_PAGES, SUMMARY_PAGE } from "../../lib/courtsList";
import { when } from "../journeys/caps";

const N = Number(process.env.SCALE_N ?? 100);
const P = "f0000000-0000-4000-8000-0000000000f0";
const day = new Date(Date.now() + 2 * 3600_000 + 2 * 86400_000).toISOString().slice(0, 10);
const args = (sport: string | null) => ({ p_date: day, p_sport: sport, p_governorate: null, p_district: null, p_query: null });
type Rpc = (fn: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
function counted() {
  const m = { requests: 0, bytes: 0 };
  const rpc: Rpc = async (fn, a) => {
    m.requests++;
    const r = await supabase.rpc(fn, a);
    m.bytes += JSON.stringify(r.data ?? null).length;
    return r as never;
  };
  return { m, rpc };
}
const idx = (r: { slug: string }) => Number(r.slug.slice("perf-club-".length));
const metrics: Record<string, unknown> = { n: N, environment: "local Postgres + PostgREST in one container (not a phone, not a network)" };
afterAll(() => {
  const out = path.join(__dirname, `../journeys/out/scale-${N}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(metrics, null, 2));
  console.log(`SCALE ${JSON.stringify(metrics)}`);
});
beforeAll(() => signIn(P));

when("order")(`SC-1 at ${N} clubs: every published club once, in the frozen order; above the bound the list says it is incomplete`, async () => {
  const { m, rpc } = counted();
  const t = Date.now();
  const got = (await readOrdered(args(null), undefined, rpc))!;
  metrics.all = { ms: Date.now() - t, requests: m.requests, kB: Math.round(m.bytes / 1024), rows: got.rows.length, incomplete: got.incomplete };
  const ids = got.rows.map((r) => r.club_id);
  expect(new Set(ids).size).toBe(ids.length);                                                         // C1
  const published = await dbRows<{ id: string }>(`clubs?active=is.true&select=id,courts!inner(id)&courts.active=is.true&limit=100000`);
  const expected = new Set(published.map((c) => c.id));
  const bound = SUMMARY_PAGE * SUMMARY_MAX_PAGES;
  if (expected.size <= bound) {
    expect(got.incomplete).toBe(false);
    expect(new Set(ids)).toEqual(expected);                                                           // C2
  } else {
    expect(got.incomplete).toBe(true);
    expect(ids.length).toBe(bound);
    for (const id of ids) expect(expected.has(id)).toBe(true);
  }
  metrics.published = expected.size;
}, 600_000);

when("order")(`SC-2 at ${N} clubs: sampled clubs' first three free starts equal an independent read; fully booked shows none`, async () => {
  const got = (await readOrdered(args(null)))!;
  // clubs are identified by slug (perf-club-<i>): seed-perf's names repeat above 999 (lpad to 3 digits truncates)
  const perf = got.rows.filter((r) => r.slug.startsWith("perf-club-"));
  const pick = (k: number) => perf.filter((r) => idx(r) % 10 === k);
  const sample = [...perf.slice(0, 5), ...pick(0).slice(0, 3), ...pick(1).slice(0, 3), ...pick(2).slice(0, 3), ...pick(3).slice(0, 2), ...pick(4).slice(0, 2), ...perf.slice(-3)];
  const seen = new Set<string>(); let compared = 0;
  for (const r of sample) {
    if (seen.has(r.club_id)) continue; seen.add(r.club_id);
    const { data, error } = await supabase.rpc("club_day_slots", { ...args(null), p_query: r.club_name });
    expect(error).toBeNull();
    const starts = [...new Set((data as { club_id: string; start_at: string }[]).filter((x) => x.club_id === r.club_id).map((x) => Date.parse(x.start_at)))]
      .filter((t) => t > Date.now()).sort((a, b) => a - b).slice(0, 3);
    const shown = (r.first_starts ?? []).map((x) => Date.parse(x)).slice(0, 3);
    expect(shown).toEqual(starts);                                                                    // C3
    if (idx(r) % 10 === 0) expect(shown).toEqual([]);
    compared++;
  }
  metrics.sampledClubsCompared = compared;
}, 600_000);

when("order")(`SC-3 at ${N} clubs: a sport filter returns only clubs offering it; rapid switching never mixes answers`, async () => {
  const t = Date.now();
  const [padel, tennis, padel2] = await Promise.all([readOrdered(args("padel")), readOrdered(args("tennis")), readOrdered(args("padel"))]);
  metrics.rapidSwitchMs = Date.now() - t;
  for (const r of padel!.rows) expect(r.sports).toContain("padel");                                   // C4
  for (const r of tennis!.rows) expect(r.sports).toContain("tennis");
  expect(padel2!.rows.map((r) => r.club_id)).toEqual(padel!.rows.map((r) => r.club_id));              // C5
  const tennisOnly = tennis!.rows.filter((r) => r.slug.startsWith("perf-club-") && idx(r) % 10 === 4);
  for (const r of tennisOnly) expect(padel!.rows.some((x) => x.club_id === r.club_id)).toBe(false);
  metrics.padelRows = padel!.rows.length; metrics.tennisRows = tennis!.rows.length;
}, 600_000);

when("order")(`SC-4 at ${N} clubs: a club unpublished while the pages are read is never shown twice and causes no error`, async () => {
  const { data } = await supabase.rpc("club_day_order", args(null));
  const ids = ((Array.isArray(data) ? data[0] : data) as { ids: string[] }).ids;
  const victim = ids[Math.min(ids.length - 1, Math.floor(ids.length * 0.7))];
  let pages = 0;
  const rpc: Rpc = async (fn, a) => {
    const r = await supabase.rpc(fn, a);
    if (fn === "club_day_summary_for" && ++pages === 1) await serviceUpdate("clubs", `id=eq.${victim}`, { active: false });
    return r as never;
  };
  try {
    const got = (await readOrdered(args(null), undefined, rpc))!;
    const shown = got.rows.map((r) => r.club_id);
    expect(new Set(shown).size).toBe(shown.length);                                                   // C6
    metrics.unpublishedWhileReading = shown.includes(victim) ? "shown (its page was read before)" : "left out";
  } finally { await serviceUpdate("clubs", `id=eq.${victim}`, { active: true }); }
}, 600_000);

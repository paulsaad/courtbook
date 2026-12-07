/**
 * Availability (§1, 7 Dec) on the REAL local database: the app's own reads (lib/courtsList.ts, lib/queries.ts) against
 * the server at this stage — club_day_summary / club_slots on a 0129 server (Main #327), club_day_slots before it.
 * The old function is the yardstick: on every stage both reads must say the same thing about the same club and day.
 * Its own club, courts, prices and players (seed-avail.sql), so nothing here moves another journey's fixture.
 */
import type { ReactNode } from "react";
import { randomUUID } from "node:crypto";
import { renderHook, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { calls, jwt, signIn, supabase } from "./localSupabase";
import { dbRows, net, serviceInsert, show, texts } from "./fixtures";
import { readOrdered, readSummary, SummaryContractError, useCourtsList } from "../../lib/courtsList";
import { serviceUpdate } from "./fixtures";
import { useClubDaySlots } from "../../lib/queries";
import { useClubInfo } from "../../lib/clubInfo";
import { reserve } from "../../lib/reserve";
import { reserveAsShown } from "./quoted";
import type { DaySlot } from "../../lib/courts";
import Booking from "../../app/booking/[id]";

const CLUB = "c7000000-0000-4000-8000-0000000000c7";
const NAME = "Synthetic Availability Club";
const K1 = "c7100000-0000-4000-8000-0000000000c7";
const P = (n: 7 | 8 | 9) => `a${n}000000-0000-4000-8000-0000000000a${n}`;
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const beirutDay = (ahead: number) => new Date(Date.now() + 2 * 3600_000 + ahead * 86400_000).toISOString().slice(0, 10);
const wrapper = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};
/** The yardstick: the 0.8.0 function, every free start of this club that day. */
async function truth(date: string, sport: string | null): Promise<DaySlot[]> {
  const { data, error } = await supabase.rpc("club_day_slots", { p_date: date, p_sport: sport, p_governorate: null, p_district: null, p_query: NAME });
  if (error) throw error;
  return ((data ?? []) as DaySlot[]).filter((r) => r.club_id === CLUB);
}
const key = (r: { court_id: string; start_at: string; free_minutes: number }) => `${r.court_id}@${new Date(r.start_at).toISOString()}/${r.free_minutes}`;
const has = (fn: string) => calls.some((c) => c.url.includes(`/rpc/${fn}`));
/** Whether this stage's server takes quoted reservations (0130). */
const quoted = async () => (await supabase.rpc("booking_quote", { p_court: K1, p_start: new Date(Date.now() + 86400_000).toISOString(), p_end: new Date(Date.now() + 90000_000).toISOString() })).error?.code !== "PGRST202";
/** What this stage's server has: Main's final summary (p_after), an earlier draft of it, or none (0.8.0). */
async function summaryKind(): Promise<"final" | "draft" | "none"> {
  const a = await supabase.rpc("club_day_summary", { p_date: beirutDay(2), p_limit: 1, p_after: null });
  if (!a.error) return "final";
  const b = await supabase.rpc("club_day_summary", { p_date: beirutDay(2), p_limit: 1 });
  return b.error?.code === "PGRST202" ? "none" : "draft";
}

beforeEach(() => net.online());
afterEach(() => signIn(null));

test("AV-1 club page: the app's read of one club equals the 0.8.0 function's, for 3 days and every sport filter", async () => {
  signIn(P(7));
  const info = await renderHook(() => useClubInfo(CLUB), { wrapper });
  await waitFor(() => expect(info.result.current.isSuccess).toBe(true), { timeout: 15000 });
  for (const ahead of [1, 3, 6]) for (const sport of [null, "padel", "tennis"]) {
    const date = beirutDay(ahead);
    calls.length = 0;
    const h = await renderHook(() => useClubDaySlots(CLUB, date, sport, info.result.current), { wrapper });
    await waitFor(() => expect(h.result.current.isSuccess).toBe(true), { timeout: 15000 });
    const usedNew = has("club_slots");
    const want = (await truth(date, sport)).map(key).sort();
    expect(h.result.current.data!.map(key).sort()).toEqual(want);
    expect(want.length).toBeGreaterThan(0);
    // the names and grid the screen draws come from the club's own Info: the same as the old rows
    const t = new Map((await truth(date, sport)).map((r) => [r.court_id, r.court_name]));
    for (const r of h.result.current.data!) expect(r.court_name).toBe(t.get(r.court_id));
    if (usedNew) expect(calls.filter((c) => c.url.includes("/rpc/club_day_slots") && !c.body.includes(NAME))).toEqual([]);
    await h.unmount();
  }
});

test("AV-2 Courts list: this club's card says what the 0.8.0 function says (free courts, first time); one read per 100 clubs", async () => {
  signIn(P(7));
  const date = beirutDay(2);
  const kind = await summaryKind();
  calls.length = 0;
  const h = await renderHook(() => useCourtsList(date, null, null, null), { wrapper });
  if (kind === "draft") {                            // not the reviewed contract: an error, never the expensive legacy read
    await waitFor(() => expect(h.result.current.isError).toBe(true), { timeout: 20000 });
    expect(h.result.current.error).toBeInstanceOf(SummaryContractError);
    expect(has("club_day_slots")).toBe(false);
    return;
  }
  await waitFor(() => expect(h.result.current.isSuccess).toBe(true), { timeout: 20000 });
  const appCalls = [...calls];                       // before the yardstick's own read below
  const card = h.result.current.data!.clubs.find((c) => c.id === CLUB)!;
  const rows = await truth(date, null);
  const starts = [...new Set(rows.map((r) => new Date(r.start_at).toISOString()))].sort();
  expect(card.courtCount).toBe(new Set(rows.map((r) => r.court_id)).size);
  expect(card.starts[0]).toBe(starts[0]);
  if (card.startCount != null) { expect(card.startCount).toBe(starts.length); expect(card.starts.slice(0, 3)).toEqual(starts.slice(0, 3)); }
  expect(h.result.current.data!.source).toBe(kind === "final" ? "summary" : "slots");
  if (h.result.current.data!.source === "summary") {
    expect(card.startCount).toBe(starts.length);     // Main's start_times
    expect(card.starts).toEqual(starts.slice(0, 3));
    const pages = appCalls.filter((c) => c.url.includes("/rpc/club_day_summary")).length;
    expect(pages).toBe(Math.ceil(h.result.current.data!.clubs.length / 100) || 1);
    expect(appCalls.some((c) => c.url.includes("/rpc/club_day_slots"))).toBe(false);
  }
});

test("AV-3 availability changes while browsing: another player takes a shown time; the list re-reads without it; the stale tap is refused; one booking", async () => {
  if (!(await quoted())) return;                    // booking needs 0130 (reserve_quoted): a server without it books nothing (PA-0)
  signIn(P(8));
  const date = beirutDay(4);
  const info = await renderHook(() => useClubInfo(CLUB), { wrapper });
  await waitFor(() => expect(info.result.current.isSuccess).toBe(true), { timeout: 15000 });
  const h = await renderHook(() => useClubDaySlots(CLUB, date, "padel", info.result.current), { wrapper });
  await waitFor(() => expect(h.result.current.isSuccess).toBe(true), { timeout: 15000 });
  const pick = h.result.current.data!.find((r) => r.court_id === K1 && r.free_minutes >= 60)!;
  const start = new Date(pick.start_at), end = new Date(start.getTime() + 60 * 60_000);
  const other = await reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: CLUB, courtId: K1, start, end }, { auth: { token: token(P(9)) } });
  expect(other.kind).toBe("reserved");
  await h.result.current.refetch();
  await waitFor(() => expect(h.result.current.data!.some((r) => r.court_id === K1 && Date.parse(r.start_at) === start.getTime())).toBe(false));
  const stale = await reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: CLUB, courtId: K1, start, end }, { auth: { token: token(P(8)) } });
  expect(stale.kind).toBe("refused");
  const live = await dbRows<{ player_id: string }>(`bookings?court_id=eq.${K1}&start_at=eq.${encodeURIComponent(start.toISOString())}&status=neq.cancelled&select=player_id`);
  expect(live.map((b) => b.player_id)).toEqual([P(9)]);
});

test("AV-5 Main's 0129 on the real server: first_starts (≤ 3 with §5, ≤ 6 before; distinct, ascending), start_times, keyset cursor, bad_cursor", async () => {
  if ((await summaryKind()) !== "final") return;     // older stages: AV-2 covers them
  const cap = (await supabase.rpc("club_day_order", { p_date: beirutDay(2) })).error?.code === "PGRST202" ? 6 : 3;
  signIn(P(7));
  const args = { p_date: beirutDay(2), p_sport: null, p_governorate: null, p_district: null, p_query: null };
  const all = await supabase.rpc("club_day_summary", { ...args, p_limit: 500, p_after: null });
  expect(all.error).toBeNull();
  const rows = all.data as { club_id: string; first_starts: string[]; start_times: number; free_starts: number; total_clubs: number }[];
  expect(rows.length).toBeGreaterThan(1);
  for (const r of rows) {
    expect(Array.isArray(r.first_starts)).toBe(true);
    expect(r.first_starts.length).toBeLessThanOrEqual(cap);
    expect(r.first_starts.length).toBe(Math.min(cap, r.start_times));
    const t = r.first_starts.map((x) => Date.parse(x));
    expect([...t].sort((a, b) => a - b)).toEqual(t);
    expect(new Set(t).size).toBe(t.length);
    expect(r.total_clubs).toBe(rows.length);
  }
  // pages of one, joined by the cursor: the same clubs in the same order
  const paged: string[] = [];
  let after: string | null = null;
  for (let i = 0; i < rows.length + 1; i++) {
    const { data, error }: { data: unknown; error: unknown } = await supabase.rpc("club_day_summary", { ...args, p_limit: 1, p_after: after });
    expect(error).toBeNull();
    if (!(data as unknown[]).length) break;
    after = (data as { club_id: string }[])[0].club_id;
    paged.push(after);
  }
  expect(paged).toEqual(rows.map((r) => r.club_id));
  const bad = await supabase.rpc("club_day_summary", { ...args, p_limit: 1, p_after: randomUUID() });
  expect(bad.error?.message).toMatch(/bad_cursor/);
  // the app's reader on the same server: every club, once
  const got = await readSummary(args);
  expect(got!.rows.map((r) => r.club_id)).toEqual(rows.map((r) => r.club_id));
});

test("AV-6 §5 frozen listing on the real server: pages of one id; a club renamed between pages keeps its place; nothing skipped or repeated", async () => {
  const has = (await supabase.rpc("club_day_order", { p_date: beirutDay(2) })).error?.code !== "PGRST202";
  if (!has) return;
  signIn(P(7));
  const args = { p_date: beirutDay(2), p_sport: null, p_governorate: null, p_district: null, p_query: null };
  const { data } = await supabase.rpc("club_day_order", args);
  const ids = ((Array.isArray(data) ? data[0] : data) as { ids: string[] }).ids;
  expect(ids.length).toBeGreaterThan(2);
  const last = ids[ids.length - 1];
  const [{ name: original }] = await dbRows<{ name: string }>(`clubs?id=eq.${last}&select=name`);
  let pages = 0;
  const rpc = async (fn: string, a: Record<string, unknown>) => {
    const r = await supabase.rpc(fn, a);
    // after the first page, the club at the END of the listing is renamed so that it would sort first
    if (fn === "club_day_summary_for" && ++pages === 1) await serviceUpdate("clubs", `id=eq.${ids[ids.length - 1]}`, { name: "AAA Synthetic renamed while reading" });
    return r as { data: unknown; error: { code?: string; message?: string } | null };
  };
  try {
    const got = (await readOrdered(args, undefined, rpc, 1))!;
    expect(got.rows.map((r) => r.club_id)).toEqual(ids);
    expect(pages).toBe(ids.length);
  } finally {
    await serviceUpdate("clubs", `id=eq.${last}`, { name: original });
  }
});

test("AV-4 the price changes between what the player saw and the booking: the booking keeps the database's price, and the booking screen says it changed", async () => {
  if (!(await quoted())) return;                    // booking needs 0130 (reserve_quoted): a server without it books nothing (PA-0)
  signIn(P(7));
  const date = beirutDay(5);
  const start = new Date(`${date}T10:00:00+02:00`), end = new Date(start.getTime() + 60 * 60_000);
  const { data: seen } = await supabase.rpc("quote_price", { p_court: K1, p_start: start.toISOString(), p_end: end.toISOString() });
  expect(Number(seen)).toBe(25);
  await serviceInsert("price_rules", [{ club_id: CLUB, court_id: K1, start_time: "09:00", end_time: "12:00", price_usd: 40, label: "Changed" }]);
  const r = await reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: CLUB, courtId: K1, start, end }, { auth: { token: token(P(7)) } });
  expect(r.kind).toBe("reserved");
  const id = (r as { value: { bookingId: string } }).value.bookingId;
  const [b] = await dbRows<{ price_usd: number }>(`bookings?id=eq.${id}&select=price_usd`);
  expect(Number(b.price_usd)).toBe(40);
  await show(<Booking />, { id, new: "1", seen: "25" });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Court booked/), { timeout: 15000 });
  const t = texts().join(" ");
  expect(t).toMatch(/\$40/);
  expect(t).toMatch(/price changed/i);
  expect(t).toMatch(/\$25/);
  expect(screen.getByTestId("booking-price-changed")).toBeTruthy();
});

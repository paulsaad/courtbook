// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: nav.replace }) }));

// next/link needs a router in tests and all we want is an anchor
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

type Resp = { data: unknown[] | null; error: unknown };
/** What a query looked like by the time it was awaited. `court_id` is set only by the week read,
 *  which is how a test tells the day's request apart from the week's. */
type Query = { table: string; filters: Record<string, unknown> };
/** Each test programmes what a given query answers, and when. */
let handler: (q: Query) => Promise<Resp>;
/** Each test may programme the RPCs too (staff_book, club_recent_guests …); by default they answer nothing. */
let rpcImpl: (fn: string, args: unknown) => Promise<{ data: unknown; error: { message: string } | null }> = async () => ({ data: [], error: null });

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    // a fresh builder per from(), or two queries running together would share one `then`
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const b: Record<string, unknown> = {};
      for (const m of ["or", "not", "lt", "gt", "order", "insert"]) b[m] = () => b;
      b.delete = () => { filters.op = "delete"; return b; };
      // landed.ts reads one row back (maybeSingle): the first row or null
      b.maybeSingle = () => ({ then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        handler({ table, filters }).then((r) => ({ data: Array.isArray(r.data) ? r.data[0] ?? null : null, error: r.error }), rej).then(res, rej) });
      b.select = (cols: string) => { filters.select = cols; return b; };
      b.eq = (col: string, val: unknown) => { filters[col] = val; return b; };
      b.in = (col: string, vals: unknown[]) => { filters[col] = vals; return b; };
      b.then = (res: (v: Resp) => unknown, rej?: (e: unknown) => unknown) =>
        handler({ table, filters }).then(res, rej);
      return b;
    },
    // M1 (0125): the desk reads bookings through functions; they answer from the same programmed `handler`, as a
    // "bookings" query whose filters are the function's arguments (rpc names which function was called)
    rpc: (fn: string, args: unknown) => {
      const a = (args ?? {}) as Record<string, unknown>;
      // lazy, like the real client's builder: the query runs when it is awaited, not when it is built
      const lazy = (q: Query) => ({ then: (res: (v: Resp) => unknown, rej?: (e: unknown) => unknown) => handler(q).then(res, rej) });
      if (fn === "desk_bookings") return lazy({ table: "bookings", filters: { rpc: fn, club_id: a.p_club, ...(a.p_court ? { court_id: a.p_court } : {}) } });
      if (fn === "desk_occupancy") return lazy({ table: "bookings", filters: { rpc: fn, club_id: a.p_club, court_id: a.p_courts } });
      if (fn === "desk_cancelled_bookings") return lazy({ table: "bookings", filters: { rpc: fn, club_id: a.p_club, status: "cancelled" } });
      if (fn === "desk_booking") return lazy({ table: "bookings", filters: { rpc: fn, id: a.p_booking } });
      // 0128: these tests describe the desk on a database without request ids (staff_book_req does not exist there);
      // the request-id path has its own tests (DayCalendar.walkInRequest.test.tsx)
      if (fn === "staff_book_req") return Promise.resolve({ data: null, error: { message: "Could not find the function", code: "PGRST202" } });
      return rpcImpl(fn, args);
    },
    auth: { getUser: async () => ({ data: { user: { id: "staff-1" } } }) },
  }),
}));

import DayCalendar from "./DayCalendar";
// these tests describe a desk on a database WITHOUT request ids (before 0128): only a deployment configured for it
// (NEXT_PUBLIC_DESK_LEGACY_BOOKING=1) may book through the old call; without the flag it refuses (walkInRequest.test.ts)
process.env.NEXT_PUBLIC_DESK_LEGACY_BOOKING = "1";
import type { Block, Club, Court } from "@/lib/types";

const club: Club = {
  id: "club-1", name: "Batroun", slug: "batroun", timezone: "Asia/Beirut",
  slot_minutes: 30, cancel_cutoff_hours: 6, open_time: "08:00", close_time: "23:00",
  min_booking_minutes: 60, max_booking_minutes: 180,
};
const courtA: Court = { id: "court-a", name: "Padel 1", sport: "padel", surface: null, sort: 1, active: true };
const courtB: Court = { id: "court-b", name: "Padel 2", sport: "padel", surface: null, sort: 2, active: true };


const ok = (rows: unknown[]): Resp => ({ data: rows, error: null });

const view = (props: Partial<React.ComponentProps<typeof DayCalendar>> = {}) =>
  render(
    <DayCalendar
      club={club} courts={[courtA, courtB]} bookings={[]} blocks={[] as Block[]}
      date="2026-11-12" view="grid" sport={null} court={null} sportNames={{ padel: "Padel" }}
      {...props}
    />,
  );


/** WS7 (14 Dec): removing a block (reopening a court) is a direct delete under the database's row rules. A refused
 *  delete removes nothing and answers no error; the page must never call that saved. */
const block = { id: "k1", club_id: "club-1", court_id: "court-a", start_at: "2026-11-12T08:00:00.000Z", end_at: "2026-11-12T09:00:00.000Z", reason: "Maintenance", series_id: null };
let deletes = 0;
let deleteAnswer: Resp = { data: [{ id: "k1" }], error: null };
let blockStillThere = true;
let member = true;
beforeEach(() => {
  deletes = 0; blockStillThere = true; member = true;
  rpcImpl = async (fn) => ({ data: fn === "my_clubs" ? (member ? [{ club_id: "club-1" }] : []) : [], error: null });
  handler = async (q) => {
    if (q.table === "blocks" && q.filters.op === "delete") { deletes++; return deleteAnswer; }
    if (q.table === "blocks") return ok(blockStillThere ? [block] : []);
    return ok([]);
  };
});
afterEach(() => { cleanup(); });

async function openBlock() {
  view({ blocks: [block as unknown as Block], inWorkspace: true, memberRank: 1 });
  await act(async () => { screen.getAllByRole("button", { name: /Maintenance/ })[0].click(); });
  await act(async () => { screen.getByRole("button", { name: "Remove block" }).click(); });
}

describe("WS7: reopening a court (removing a block)", () => {
  it("removed: the database returns the deleted row; the sheet closes, no error", async () => {
    deleteAnswer = { data: [{ id: "k1" }], error: null }; blockStillThere = false;
    await openBlock();
    expect(deletes).toBe(1);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove block" })).toBeNull());
    expect(screen.queryByText(/was not removed/)).toBeNull();
  });

  it("refused (no row deleted, block still there): says it was not removed, never 'Saved'", async () => {
    deleteAnswer = { data: [], error: null }; blockStillThere = true;
    await openBlock();
    await waitFor(() => expect(screen.getByText(/The block was not removed/)).toBeDefined());
    expect(screen.queryByText(/^Saved/)).toBeNull();
  });

  it("removed from the club meanwhile (the block is only hidden): never 'removed', never 'saved'", async () => {
    deleteAnswer = { data: [], error: null }; blockStillThere = false; member = false;
    await openBlock();
    await waitFor(() => expect(screen.getByText(/The block was not removed/)).toBeDefined());
    expect(screen.queryByText(/this block as removed/)).toBeNull();
    expect(screen.queryByText(/^Saved/)).toBeNull();
  });

  it("someone else removed it first: says what the calendar shows, not 'saved'", async () => {
    deleteAnswer = { data: [], error: null }; blockStillThere = false;
    await openBlock();
    await waitFor(() => expect(screen.getByText(/this block as removed/)).toBeDefined());
    expect(screen.queryByText(/was not removed/)).toBeNull();
  });
});

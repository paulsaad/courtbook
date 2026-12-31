// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
      for (const m of ["or", "not", "lt", "gt", "order", "insert", "delete"]) b[m] = () => b;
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
import type { Block, Booking, Club, Court } from "@/lib/types";

const club: Club = {
  id: "club-1", name: "Batroun", slug: "batroun", timezone: "Asia/Beirut",
  slot_minutes: 30, cancel_cutoff_hours: 6, open_time: "08:00", close_time: "23:00",
  min_booking_minutes: 60, max_booking_minutes: 180,
};
const courtA: Court = { id: "court-a", name: "Padel 1", sport: "padel", surface: null, sort: 1, active: true };
const courtB: Court = { id: "court-b", name: "Padel 2", sport: "padel", surface: null, sort: 2, active: true };

const booking = (id: string, name: string): Booking => ({
  id, court_id: courtA.id, player_id: null, guest_name: name, guest_phone: null,
  start_at: "2026-11-12T07:00:00.000Z", end_at: "2026-11-12T08:00:00.000Z",
  status: "confirmed", source: "staff", credit_tx_id: null, price_usd: 20, fee_usd: 0,
});

const ok = (rows: unknown[]): Resp => ({ data: rows, error: null });

const view = (props: Partial<React.ComponentProps<typeof DayCalendar>> = {}) =>
  render(
    <DayCalendar
      club={club} courts={[courtA, courtB]} bookings={[]} blocks={[] as Block[]}
      date="2026-11-12" view="grid" sport={null} court={null} sportNames={{ padel: "Padel" }}
      {...props}
    />,
  );


/** Paul's E3 (12 Dec): a checked-in booking cannot be cancelled the ordinary way; a manager or the owner cancels it
 *  exceptionally, with a recorded reason (club_cancel_after_arrival, draft 0146; money consequences in the database). */
const b1 = booking("b1", "Rana Khoury");
const arrived = { booking_id: "b1", arrived_at: "2026-11-12T06:55:00.000Z", no_show_at: null, no_show_undo_until: null };
let calls: { fn: string; args: Record<string, unknown> }[] = [];
beforeEach(() => {
  handler = async () => ok([b1]);
  calls = [];
  rpcImpl = async (fn, args) => {
    calls.push({ fn, args: (args ?? {}) as Record<string, unknown> });
    if (fn === "desk_marks") return { data: [arrived], error: null };
    return { data: fn === "club_cancel_after_arrival" ? { booking: "b1", refund_due_cents: 0, replayed: false } : [], error: null };
  };
});
afterEach(() => { cleanup(); });

async function openSheet(memberRank: number, marked = true) {
  if (!marked) { const prev = rpcImpl; rpcImpl = async (fn, args) => { if (fn !== "desk_marks") return prev(fn, args); calls.push({ fn, args: {} }); return { data: [], error: null }; }; }
  view({ bookings: [b1], inWorkspace: true, memberRank });
  await waitFor(() => expect(calls.some((c) => c.fn === "desk_marks")).toBe(true));
  await act(async () => { screen.getAllByRole("button", { name: /Rana Khoury/ })[0].click(); });
}

describe("E3: cancelling a checked-in booking", () => {
  it("reception: no ordinary cancel, and says who can cancel", async () => {
    await openSheet(1);
    await waitFor(() => expect(screen.getByText(/only a manager or the owner can cancel this booking, with a reason/)).toBeDefined());
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel after check-in/ })).toBeNull();
  });

  it("manager: exceptional cancel needs a reason, then calls club_cancel_after_arrival with it", async () => {
    await openSheet(2);
    await waitFor(() => expect(screen.getByRole("button", { name: /Cancel after check-in/ })).toBeDefined());
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
    await act(async () => { screen.getByRole("button", { name: /Cancel after check-in/ }).click(); });
    const confirm = screen.getByRole("button", { name: "Confirm cancellation" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "court_unusable" } });
    expect(confirm.disabled).toBe(false);
    await act(async () => { confirm.click(); });
    const call = calls.find((c) => c.fn === "club_cancel_after_arrival");
    expect(call?.args).toMatchObject({ p_booking: "b1", p_reason: "court_unusable" });
    expect(String(call?.args.p_request)).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls.some((c) => c.fn === "club_cancel_booking")).toBe(false);
  });

  it("not checked in: the ordinary cancel is offered as before", async () => {
    await openSheet(1, false);
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeDefined();
    expect(screen.queryByRole("button", { name: /Cancel after check-in/ })).toBeNull();
  });
});

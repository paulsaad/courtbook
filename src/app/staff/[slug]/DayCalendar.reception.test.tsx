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


/** WS6 (14 Dec): staff notes (0145) and shortening (0148) in the website's booking sheet — the same contracts the app
 *  uses. Permission, price and refusals are the server's; these tests pin what the page sends and what it says. */
const b1 = { ...booking("b1", "Rana Khoury"), start_at: "2026-11-12T08:00:00.000Z", end_at: "2026-11-12T09:30:00.000Z" };
let calls: { fn: string; args: Record<string, unknown> }[] = [];
let answers: Record<string, { data: unknown; error: { message: string } | null }> = {};
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-12T05:00:00.000Z"));   // 07:00 in Beirut; the booking is 10:00–11:30
  handler = async () => ok([b1]);
  calls = []; answers = {};
  rpcImpl = async (fn, args) => {
    calls.push({ fn, args: (args ?? {}) as Record<string, unknown> });
    return answers[fn] ?? { data: [], error: null };
  };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function openSheet(inWorkspace = true, b = b1) {
  handler = async () => ok([b]);
  view({ bookings: [b], inWorkspace, memberRank: 1 });
  await act(async () => { screen.getAllByRole("button", { name: /Rana Khoury/ })[0].click(); });
}
const note = (id: number, body: string | null, extra: Record<string, unknown> = {}) => ({ note_id: id, body, created_at: "2026-11-12T04:00:00.000Z",
  created_by_name: "Maya", mine: true, withdrawn_at: null, withdrawn_by_name: null, purged: false, can_withdraw: true, ...extra });

describe("WS6: staff notes", () => {
  it("lists the booking's notes and adds one with a request id; the text is trimmed", async () => {
    answers.booking_notes_list = { data: [note(1, "Wants the lights on")], error: null };
    await openSheet();
    await waitFor(() => expect(screen.getByText("Wants the lights on")).toBeDefined());
    fireEvent.change(screen.getByLabelText("New staff note"), { target: { value: "  Bringing 2 guests  " } });
    await act(async () => { screen.getByRole("button", { name: "Add note" }).click(); });
    const add = calls.find((c) => c.fn === "add_booking_note");
    expect(add?.args).toMatchObject({ p_booking: "b1", p_body: "Bringing 2 guests" });
    expect(String(add?.args.p_request)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a refused note says why and does not clear the text; a resend reuses the same request id", async () => {
    await openSheet();
    answers.add_booking_note = { data: null, error: { message: "too_many_notes" } };
    fireEvent.change(screen.getByLabelText("New staff note"), { target: { value: "x" } });
    await act(async () => { screen.getByRole("button", { name: "Add note" }).click(); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/already has 50 notes/));
    expect((screen.getByLabelText("New staff note") as HTMLTextAreaElement).value).toBe("x");
    await act(async () => { screen.getByRole("button", { name: "Add note" }).click(); });
    const ids = calls.filter((c) => c.fn === "add_booking_note").map((c) => c.args.p_request);
    expect(ids.length).toBe(2); expect(ids[0]).toBe(ids[1]);
  });

  it("over 500 characters cannot be sent; a withdrawn note shows who withdrew it, never its text", async () => {
    answers.booking_notes_list = { data: [note(2, null, { withdrawn_at: "2026-11-12T04:30:00.000Z", withdrawn_by_name: "Owner", can_withdraw: false })], error: null };
    await openSheet();
    await waitFor(() => expect(screen.getByText(/Withdrawn by Owner/)).toBeDefined());
    expect(screen.queryByRole("button", { name: "Withdraw this note" })).toBeNull();
    fireEvent.change(screen.getByLabelText("New staff note"), { target: { value: "a".repeat(501) } });
    expect((screen.getByRole("button", { name: "Add note" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("outside the club workspace (legacy staff page) no notes are read", async () => {
    await openSheet(false);
    expect(screen.queryByTestId("booking-notes")).toBeNull();
    expect(calls.some((c) => c.fn === "booking_notes_list")).toBe(false);
  });
});

describe("WS6: shortening", () => {
  it("offers only shorter times inside the booking, asks quote_move, then sends the quoted price with what was seen", async () => {
    answers.quote_move = { data: { current: 30, new: 20, kind: "reprice" }, error: null };
    answers.shorten_booking = { data: { start_at: "2026-11-12T08:00:00.000Z", end_at: "2026-11-12T09:00:00.000Z" }, error: null };
    await openSheet();
    await act(async () => { screen.getByRole("button", { name: "Shorten" }).click(); });
    const radios = screen.getAllByRole("radio").map((r) => r.textContent);
    expect(radios).toEqual(["10:00–11:00", "10:30–11:30"]);   // min 60 min, grid 30, strictly shorter, inside 10:00–11:30
    await act(async () => { screen.getByRole("radio", { name: "10:00–11:00" }).click(); });
    await waitFor(() => expect(screen.getByText(/\$30\.00 → \$20\.00/)).toBeDefined());
    expect(screen.getByText(/Court time released: 11:00–11:30/)).toBeDefined();
    await act(async () => { screen.getByRole("button", { name: "Shorten the booking" }).click(); });
    const call = calls.find((c) => c.fn === "shorten_booking");
    expect(call?.args).toMatchObject({ p_booking: "b1", p_start: "2026-11-12T08:00:00.000Z", p_end: "2026-11-12T09:00:00.000Z", p_expected_price: 20,
      p_seen_start: b1.start_at, p_seen_end: b1.end_at });
    expect(String(call?.args.p_request)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("moving the start later: the time sent is the new one, the 'seen' times are the booking as it was opened", async () => {
    answers.quote_move = { data: { current: 30, new: 20, kind: "reprice" }, error: null };
    answers.shorten_booking = { data: {}, error: null };
    await openSheet();
    await act(async () => { screen.getByRole("button", { name: "Shorten" }).click(); });
    await act(async () => { screen.getByRole("radio", { name: "10:30–11:30" }).click(); });
    await waitFor(() => expect(screen.getByText(/Court time released: 10:00–10:30/)).toBeDefined());
    await act(async () => { screen.getByRole("button", { name: "Shorten the booking" }).click(); });
    expect(calls.find((c) => c.fn === "shorten_booking")?.args).toMatchObject({ p_start: "2026-11-12T08:30:00.000Z", p_end: "2026-11-12T09:30:00.000Z",
      p_seen_start: "2026-11-12T08:00:00.000Z", p_seen_end: "2026-11-12T09:30:00.000Z" });
    expect(calls.find((c) => c.fn === "quote_move")?.args).toMatchObject({ p_booking: "b1", p_court: "court-a", p_start: "2026-11-12T08:30:00.000Z" });
  });

  it("a refusal (collected more than the new price) is explained and never reported as saved", async () => {
    answers.quote_move = { data: { current: 30, new: 20, kind: "reprice" }, error: null };
    answers.shorten_booking = { data: null, error: { message: "collected_exceeds_new_price" } };
    await openSheet();
    await act(async () => { screen.getByRole("button", { name: "Shorten" }).click(); });
    await act(async () => { screen.getByRole("radio", { name: "10:00–11:00" }).click(); });
    await waitFor(() => expect((screen.getByRole("button", { name: "Shorten the booking" }) as HTMLButtonElement).disabled).toBe(false));
    await act(async () => { screen.getByRole("button", { name: "Shorten the booking" }).click(); });
    await waitFor(() => expect(screen.getByText(/More money has been collected than the shorter booking costs/)).toBeDefined());
    expect(screen.queryByText(/saved/i)).toBeNull();
  });

  it("no price, no send: a failed quote keeps the button off", async () => {
    answers.quote_move = { data: null, error: { message: "network" } };
    await openSheet();
    await act(async () => { screen.getByRole("button", { name: "Shorten" }).click(); });
    await act(async () => { screen.getByRole("radio", { name: "10:00–11:00" }).click(); });
    await waitFor(() => expect(screen.getByText(/Couldn.t get the price/)).toBeDefined());
    expect((screen.getByRole("button", { name: "Shorten the booking" }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some((c) => c.fn === "shorten_booking")).toBe(false);
  });

  it("not offered for an ended booking, a cancelled one, or outside the workspace", async () => {
    await openSheet(false);
    expect(screen.queryByRole("button", { name: "Shorten" })).toBeNull();
    cleanup();
    vi.setSystemTime(new Date("2026-11-12T10:00:00.000Z"));   // after the end
    await openSheet(true);
    expect(screen.queryByRole("button", { name: "Shorten" })).toBeNull();
  });

  it("a started booking keeps its start; no end in the past is offered", async () => {
    vi.setSystemTime(new Date("2026-11-12T08:20:00.000Z"));   // 10:20, booking 10:00–11:30
    await openSheet();
    await act(async () => { screen.getByRole("button", { name: "Shorten" }).click(); });
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["10:00–11:00"]);
  });
});

// @vitest-environment jsdom
/**
 * 0128 (campaign §4): the walk-in form sends one request id per submission. A lost answer is resolved by asking for
 * THIS request's outcome (desk_request_outcome), so the desk can say "Saved" truthfully, a retry returns the booking
 * already made ("Already saved"), and a changed detail is a new submission. The pre-0128 behaviour is kept in
 * DayCalendar.lostAnswer.test.tsx (database without request ids).
 */
import { DISCARD_SAVED, DISCARD_UNKNOWN } from "./walkInRequest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));

type Q = { table: string; filters: Record<string, unknown>; single: boolean };
const db = vi.hoisted(() => ({
  day: [] as unknown[],                       // what the day read returns
  found: null as null | boolean | "fail",     // what a landed check finds
  foundStatus: "cancelled" as string,         // the status desk_booking reports when found
  checks: [] as Record<string, unknown>[],    // the landed checks made (their filters)
  dayReads: 0,
  dayFail: false,
  requests: [] as string[],                   // the p_request of every staff_book_req call
  rpc: [] as { data: unknown; error: { message: string; code?: string } | null }[],
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      const q: Q = { table, filters: {}, single: false };
      const b: Record<string, unknown> = {};
      for (const m of ["or", "not", "lt", "gt", "order", "insert", "delete"]) b[m] = () => b;
      b.select = (cols: string) => { q.filters.select = cols; return b; };
      b.eq = (c: string, v: unknown) => { q.filters[c] = v; return b; };
      b.in = (c: string, v: unknown) => { q.filters[c] = v; return b; };
      b.maybeSingle = async () => {
        db.checks.push({ table, ...q.filters });
        if (db.found === "fail") return { data: null, error: { message: "TypeError: Failed to fetch" } };
        return { data: db.found ? { id: "x" } : null, error: null };
      };
      b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
        if (table === "bookings" && q.filters.select && String(q.filters.select).includes("guest_name")) db.dayReads++;
        if (db.dayFail) return Promise.resolve({ data: null, error: { message: "TypeError: Failed to fetch" } }).then(res, rej);
        return Promise.resolve({ data: table === "bookings" ? db.day : [], error: null }).then(res, rej);
      };
      return b;
    },
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      if (fn === "staff_book_req") { db.requests.push(String(args?.p_request)); return db.rpc.shift() ?? { data: [{ booking_id: "b1", replayed: false }], error: null }; }
      if (fn === "desk_request_outcome" || fn === "desk_withdraw_request") {
        db.checks.push({ rpc: fn, ...args });
        if (db.found === "fail") return { data: null, error: { message: "TypeError: Failed to fetch" } };
        return { data: db.found ? [{ booking_id: "b1", booking_status: "confirmed" }] : [], error: null };
      }
      if (["staff_book", "staff_block", "club_cancel_booking", "move_booking_priced", "mark_no_show"].includes(fn)) return db.rpc.shift() ?? { data: null, error: null };
      // M1 (0125): the day read and the landed checks go through the desk functions
      if (fn === "desk_bookings") {
        db.dayReads++;
        return db.dayFail ? { data: null, error: { message: "TypeError: Failed to fetch" } } : { data: db.day, error: null };
      }
      if (fn === "desk_walk_in_landed" || fn === "desk_booking") {
        db.checks.push({ rpc: fn, ...args });
        if (db.found === "fail") return { data: null, error: { message: "TypeError: Failed to fetch" } };
        if (fn === "desk_walk_in_landed") return { data: !!db.found, error: null };
        return { data: db.found ? [{ id: args?.p_booking, status: db.foundStatus }] : [], error: null };
      }
      return { data: [], error: null };
    },
    auth: { getUser: async () => ({ data: { user: { id: "staff-1" } } }) },
  }),
}));

import DayCalendar from "./DayCalendar";
import { DESK_UNCONFIRMED } from "./landed";
import { ALREADY_SAVED, DESK_UPDATE_REQUIRED, PENDING_EXPIRED, REQUEST_CONFLICT, SAVED_AFTER_DROP } from "./walkInRequest";
import type { Block, Booking, Club, Court } from "@/lib/types";

const club: Club = { id: "club-1", name: "Batroun", slug: "batroun", timezone: "Asia/Beirut", slot_minutes: 30, cancel_cutoff_hours: 6, open_time: "08:00", close_time: "23:00", min_booking_minutes: 60, max_booking_minutes: 180 };
const courtA: Court = { id: "court-a", name: "Padel 1", sport: "padel", surface: null, sort: 1, active: true };
const lost = { data: null, error: { message: "TypeError: Failed to fetch" } };
const walkIn = (name: string, start = "2026-11-12T08:00:00.000Z", end = "2026-11-12T09:00:00.000Z"): Booking => ({
  id: "w-" + name, court_id: courtA.id, player_id: null, guest_name: name, guest_phone: null, start_at: start, end_at: end,
  status: "confirmed", source: "staff", credit_tx_id: null, price_usd: 20, fee_usd: 0,
});
const view = (bookings: Booking[] = [], date = "2026-11-12") => render(
  <DayCalendar club={club} courts={[courtA]} bookings={bookings} blocks={[] as Block[]} date={date} view="grid" sport={null} court={null} sportNames={{ padel: "Padel" }} staffId="staff-1" />,
);
async function addWalkIn(name: string) {
  await act(async () => { screen.getByRole("button", { name: /^Add booking Padel 1 10:00/ }).click(); });
  fireEvent.change(screen.getByLabelText("Customer name"), { target: { value: name } });
  await act(async () => { screen.getByRole("button", { name: "Add booking" }).click(); });
}
const sheetOpen = () => screen.queryByLabelText("Customer name") !== null || screen.queryByRole("button", { name: "Confirm cancellation" }) !== null;

beforeEach(() => { db.day = []; db.found = null; db.checks = []; db.dayReads = 0; db.rpc = []; db.dayFail = false; db.requests = []; });
afterEach(() => { cleanup(); localStorage.clear(); });

const notice = () => screen.queryByRole("status")?.textContent ?? null;
describe("desk walk-in with a request id (0128)", () => {
  it("sends one request id; a lost answer whose request DID land is reported as saved (it is this desk's own booking)", async () => {
    view();
    db.rpc = [lost]; db.found = true; db.day = [walkIn("Walk-in Ali")];
    await addWalkIn("Walk-in Ali");
    await waitFor(() => expect(sheetOpen()).toBe(false));
    expect(notice()).toContain(SAVED_AFTER_DROP);
    expect(db.checks.at(-1)).toMatchObject({ rpc: "desk_request_outcome", p_club: "club-1", p_request: db.requests[0] });
    expect(db.checks.some((c) => c.rpc === "desk_walk_in_landed")).toBe(false);   // never the court/time/name guess
  });
  it("a lost answer whose request did not land (yet): uncertain, the sheet stays; the retry reuses the SAME request id", async () => {
    view();
    db.rpc = [lost]; db.found = false;
    await addWalkIn("Walk-in Bea");
    await waitFor(() => expect(screen.getByText(DESK_UNCONFIRMED)).toBeTruthy());
    expect(sheetOpen()).toBe(true);
    db.rpc = [{ data: [{ booking_id: "b1", replayed: true }], error: null }];
    await act(async () => { screen.getByRole("button", { name: "Add booking" }).click(); });
    await waitFor(() => expect(sheetOpen()).toBe(false));
    expect(db.requests).toHaveLength(2);
    expect(db.requests[1]).toBe(db.requests[0]);
    expect(notice()).toContain(ALREADY_SAVED);
  });
  it("a changed detail is a new submission: a new request id", async () => {
    view();
    db.rpc = [{ data: null, error: { message: "slot_taken" } }];
    await addWalkIn("Walk-in Cem");
    await waitFor(() => expect(db.requests).toHaveLength(1));
    fireEvent.change(screen.getByLabelText("Customer name"), { target: { value: "Walk-in Cem Two" } });
    await act(async () => { screen.getByRole("button", { name: "Add booking" }).click(); });
    await waitFor(() => expect(db.requests).toHaveLength(2));
    expect(db.requests[1]).not.toBe(db.requests[0]);
  });
  it("request_conflict is explained, and the next submission gets a fresh id", async () => {
    view();
    db.rpc = [{ data: null, error: { message: "request_conflict" } }];
    await addWalkIn("Walk-in Dan");
    await waitFor(() => expect(screen.getByText(REQUEST_CONFLICT)).toBeTruthy());
    await act(async () => { screen.getByRole("button", { name: "Add booking" }).click(); });
    await waitFor(() => expect(db.requests).toHaveLength(2));
    expect(db.requests[1]).not.toBe(db.requests[0]);
  });
  it("after a success the next booking is a new submission", async () => {
    view();
    await addWalkIn("Walk-in Eva");
    await waitFor(() => expect(sheetOpen()).toBe(false));
    await addWalkIn("Walk-in Eva");
    await waitFor(() => expect(db.requests).toHaveLength(2));
    expect(db.requests[1]).not.toBe(db.requests[0]);
  });
});

describe("unresolved walk-ins after a refresh or a closed browser (0128, browser storage)", () => {
  const stored = (id: string, at = Date.now()) => localStorage.setItem("matchslot.desk.walkins.club-1.staff-1", JSON.stringify([{ id, key: "k", at,
    w: { club: "club-1", court: "court-a", start: "2026-11-12T08:00:00.000Z", end: "2026-11-12T09:00:00.000Z", name: "Walk-in Gus", phone: "" } }]));
  it("the uncertain submission is still there after the page is opened again; Check finds it saved: resolved, no second booking", async () => {
    stored("req-1");
    view();
    expect((await screen.findByTestId("pending-walkins")).textContent).toContain("Not confirmed yet: a walk-in for Walk-in Gus on Padel 1");
    db.found = true;
    await act(async () => { screen.getByRole("button", { name: "Check" }).click(); });
    await waitFor(() => expect(screen.queryByTestId("pending-walkins")).toBeNull());
    expect(db.checks.at(-1)).toMatchObject({ rpc: "desk_request_outcome", p_request: "req-1" });
    expect(db.requests).toHaveLength(0);                                   // nothing re-sent
    expect(localStorage.getItem("matchslot.desk.walkins.club-1.staff-1")).toBe("[]");
  });
  it("Check finds it not saved: 'Book it now' re-sends the SAME request id", async () => {
    stored("req-2");
    view();
    db.found = false;
    const check2 = await screen.findByRole("button", { name: "Check" });
    await act(async () => { check2.click(); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Book it now" })).toBeTruthy());
    await act(async () => { screen.getByRole("button", { name: "Book it now" }).click(); });
    await waitFor(() => expect(screen.queryByTestId("pending-walkins")).toBeNull());
    expect(db.requests).toEqual(["req-2"]);
  });
  it("Check while still offline: it stays, and says so", async () => {
    stored("req-3");
    view();
    db.found = "fail";
    const check3 = await screen.findByRole("button", { name: "Check" });
    await act(async () => { check3.click(); });
    await waitFor(() => expect(screen.getByTestId("pending-walkins").textContent).toContain("Couldn't check"));
    expect(localStorage.getItem("matchslot.desk.walkins.club-1.staff-1")).toContain("req-3");
  });
  it("older than a day: dropped with a notice to check the calendar", async () => {
    stored("req-4", Date.now() - 25 * 3600_000);
    view();
    await waitFor(() => expect(screen.getAllByRole("status").map((e) => e.textContent).join(" ")).toContain(PENDING_EXPIRED));
    expect(screen.queryByTestId("pending-walkins")).toBeNull();
  });
  it("an uncertain submission (no answer, calendar unreadable) is kept for after a refresh", async () => {
    view();
    db.rpc = [lost]; db.found = "fail";
    await addWalkIn("Walk-in Hal");
    await waitFor(() => expect(db.requests).toHaveLength(1));
    await waitFor(() => expect(localStorage.getItem("matchslot.desk.walkins.club-1.staff-1")).toContain(db.requests[0]));
  });
  it("a database without staff_book_req and no legacy flag: refused, nothing booked through the old call", async () => {
    view();
    db.rpc = [{ data: null, error: { message: "Could not find the function", code: "PGRST202" } }];
    await addWalkIn("Walk-in Ivo");
    await waitFor(() => expect(screen.getByText(DESK_UPDATE_REQUIRED)).toBeTruthy());
  });
});


describe("§4 (7 Dec): stored per staff account; Discard checks first", () => {
  const W = { club: "club-1", court: "court-a", start: "2026-11-12T08:00:00.000Z", end: "2026-11-12T09:00:00.000Z", name: "Walk-in Guest", phone: "+96170111222" };
  const put = (k: string, id: string) => localStorage.setItem(k, JSON.stringify([{ id, at: Date.now(), w: W }]));
  it("another receptionist's unconfirmed walk-ins (a guest's name and phone) are not shown, and leave this browser", async () => {
    put("matchslot.desk.walkins.club-1.staff-2", "other-1");      // another account, same club, same browser
    put("matchslot.desk.walkins.club-1", "legacy-1");             // the pre-§4 list (no account)
    put("matchslot.desk.walkins.club-9.staff-2", "other-club");   // another club: not this calendar's business
    view();
    await waitFor(() => expect(localStorage.getItem("matchslot.desk.walkins.club-1.staff-2")).toBeNull());
    expect(localStorage.getItem("matchslot.desk.walkins.club-1")).toBeNull();
    expect(localStorage.getItem("matchslot.desk.walkins.club-9.staff-2")).not.toBeNull();
    expect(screen.queryByTestId("pending-walkins")).toBeNull();
    expect(document.body.textContent).not.toContain("Walk-in Guest");
  });
  it("Discard of a walk-in whose request landed after the check (it was on its way): not discarded, reported saved, so it is not entered twice", async () => {
    put("matchslot.desk.walkins.club-1.staff-1", "mine-1");
    view();
    await screen.findByTestId("pending-walkins");
    db.found = false;                                                    // Check: not received (so Discard is offered)
    await act(async () => { screen.getByRole("button", { name: "Check" }).click(); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy());
    db.found = true;
    await act(async () => { screen.getByRole("button", { name: "Discard" }).click(); });
    await waitFor(() => expect(screen.queryByTestId("pending-walkins")).toBeNull());
    expect(screen.getAllByRole("status").map((e) => e.textContent).join(" ")).toContain(DISCARD_SAVED);
    expect(db.checks.at(-1)).toMatchObject({ rpc: "desk_withdraw_request", p_request: "mine-1" });
  });
  it("Discard while the outcome cannot be checked (offline): kept", async () => {
    put("matchslot.desk.walkins.club-1.staff-1", "mine-2");
    view();
    await screen.findByTestId("pending-walkins");
    db.found = false;                                                    // Check: not received (so Discard is offered)
    await act(async () => { screen.getByRole("button", { name: "Check" }).click(); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy());
    db.found = "fail";
    await act(async () => { screen.getByRole("button", { name: "Discard" }).click(); });
    await waitFor(() => expect(screen.getAllByRole("status").map((e) => e.textContent).join(" ")).toContain(DISCARD_UNKNOWN));
    expect(localStorage.getItem("matchslot.desk.walkins.club-1.staff-1")).toContain("mine-2");
  });
  it("Discard of one the database never received: discarded, nothing booked", async () => {
    put("matchslot.desk.walkins.club-1.staff-1", "mine-3");
    view();
    await screen.findByTestId("pending-walkins");
    db.found = false;                                                    // Check: not received (so Discard is offered)
    await act(async () => { screen.getByRole("button", { name: "Check" }).click(); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy());
    db.found = false;
    await act(async () => { screen.getByRole("button", { name: "Discard" }).click(); });
    await waitFor(() => expect(screen.queryByTestId("pending-walkins")).toBeNull());
    expect(db.requests).toHaveLength(0);
    expect(localStorage.getItem("matchslot.desk.walkins.club-1.staff-1")).toBe("[]");
  });
  it("the details are stored once (no second copy in a key)", async () => {
    view();
    db.rpc = [lost]; db.found = "fail";
    await addWalkIn("Walk-in Once");
    await waitFor(() => expect(localStorage.getItem("matchslot.desk.walkins.club-1.staff-1")).toContain(db.requests[0]));
    const raw = localStorage.getItem("matchslot.desk.walkins.club-1.staff-1")!;
    expect(raw.split("Walk-in Once").length - 1).toBe(1);
  });
});

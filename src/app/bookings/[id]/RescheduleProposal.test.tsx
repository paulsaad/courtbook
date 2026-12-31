// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: nav.refresh }) }));
let rpcImpl: (fn: string, args: unknown) => Promise<{ data: unknown; error: { message: string } | null }>;
const calls: { fn: string; args: unknown }[] = [];
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: (fn: string, args: unknown) => { calls.push({ fn, args }); return rpcImpl(fn, args); } }) }));

import RescheduleProposal from "./RescheduleProposal";
import type { Proposal } from "@/lib/reschedule090";

/** WS6 (14 Dec): the player's side of a club's proposed new time, on the website (0149). */
const p = (extra: Partial<Proposal> = {}): Proposal => ({ proposal_id: "p1", booking_id: "b1", club_name: "Batroun Padel", status: "open",
  from_court: "Padel 1", from_start: "2026-11-12T16:00:00.000Z", from_end: "2026-11-12T17:00:00.000Z",
  to_court: "Padel 2", to_start: "2026-11-12T17:00:00.000Z", to_end: "2026-11-12T18:00:00.000Z",
  price: 30, current_price: 25, expires_at: "2026-11-12T15:00:00.000Z", failure: null, ...extra });
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-12T10:00:00.000Z"));
  calls.length = 0; nav.refresh.mockClear();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("WS6: a club's proposed new time (player)", () => {
  it("shows both times in the club's zone, the price change, and the original stays until accepted", () => {
    render(<RescheduleProposal proposal={p()} tz="Asia/Beirut" />);
    expect(screen.getByText("Batroun Padel proposes another time")).toBeDefined();
    expect(screen.getByText("Thu 12 Nov · 18:00–19:00")).toBeDefined();
    expect(screen.getByText("Thu 12 Nov · 19:00–20:00")).toBeDefined();
    expect(screen.getByText(/\$30 \(price changes\)/)).toBeDefined();
    expect(screen.getByText(/Your booking stays as it is until you accept/)).toBeDefined();
  });

  it("accept: says done only when the server answers accepted, then reads the page again", async () => {
    rpcImpl = async () => ({ data: { status: "accepted" }, error: null });
    render(<RescheduleProposal proposal={p()} tz="Asia/Beirut" />);
    await act(async () => { screen.getByRole("button", { name: "Accept the new time" }).click(); });
    expect(calls[0]).toEqual({ fn: "accept_reschedule", args: { p_proposal: "p1" } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Done: your booking is now at the new time."));
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("a lost or unclear answer is never 'accepted'", async () => {
    for (const ans of [{ data: null, error: { message: "fetch failed" } }, { data: { status: "weird" }, error: null }]) {
      rpcImpl = async () => ans;
      render(<RescheduleProposal proposal={p()} tz="Asia/Beirut" />);
      await act(async () => { screen.getByRole("button", { name: "Accept the new time" }).click(); });
      await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/couldn't confirm the answer/));
      expect(screen.queryByText(/Done:/)).toBeNull();
      cleanup();
    }
  });

  it("failed (slot taken) explains that the booking stayed", async () => {
    rpcImpl = async () => ({ data: { status: "failed", reason: "slot_taken" }, error: null });
    render(<RescheduleProposal proposal={p()} tz="Asia/Beirut" />);
    await act(async () => { screen.getByRole("button", { name: "Accept the new time" }).click(); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/booked by someone else meanwhile/));
  });

  it("decline sends decline_reschedule; cancelling the confirm sends nothing", async () => {
    rpcImpl = async () => ({ data: "declined", error: null });
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    render(<RescheduleProposal proposal={p()} tz="Asia/Beirut" />);
    await act(async () => { screen.getByRole("button", { name: "Keep my booking" }).click(); });
    expect(calls.length).toBe(0);
    await act(async () => { screen.getByRole("button", { name: "Keep my booking" }).click(); });
    expect(calls[0]).toEqual({ fn: "decline_reschedule", args: { p_proposal: "p1" } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Declined/));
  });

  it("expired or decided: no buttons, only what happened", () => {
    render(<RescheduleProposal proposal={p({ expires_at: "2026-11-12T09:00:00.000Z" })} tz="Asia/Beirut" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/It expired/)).toBeDefined();
    cleanup();
    render(<RescheduleProposal proposal={p({ status: "withdrawn" })} tz="Asia/Beirut" />);
    expect(screen.getByText(/The club withdrew it/)).toBeDefined();
  });
});

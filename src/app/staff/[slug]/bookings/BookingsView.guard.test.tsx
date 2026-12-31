// @vitest-environment jsdom
/** Review of #441 at 84c9c0d6: the bookings page's every-date search and day list on an open page (H1–H6). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: nav.refresh, push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
const calls = vi.hoisted(() => ({ find: [] as { term: string; resolve: (v: unknown) => void }[], access: { ok: true, viewer: "v-alpha", rank: 1 } as unknown }));
vi.mock("./actions", () => ({ findEveryDate: (_s: string, term: string) => new Promise((resolve) => { calls.find.push({ term, resolve }); }) }));
vi.mock("../access", () => ({ accessNow: async () => calls.access }));

import { BookingsView, type Row } from "./BookingsView";

const row: Row = { id: "r1", court: "Court 1", start: "2026-12-12T08:00:00Z", end: "2026-12-12T09:00:00Z", status: "confirmed", source: "staff", who: "Day Person", phone: "+961 71 444 900", price: 30 };
const found = (name: string) => ({ booking_id: name, court_id: "k", court_name: "Court 9", start_at: "2026-12-20T10:00:00Z", end_at: "2026-12-20T11:00:00Z",
  status: "confirmed", source: "staff", name, phone: null, upcoming: true, total_matches: 1 });
const ok = (names: string[], extra: Partial<{ viewer: string; rank: number }> = {}) => ({ ok: true, rows: names.map(found), total: names.length, viewer: "v-alpha", rank: 1, ...extra });
const view = () => render(<BookingsView slug="cedars" timezone="Asia/Beirut" rank={1} viewer="v-alpha" rows={[row]} days={1} counts={{ all: 1, confirmed: 1 }} />);
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const everyDate = async (term: string) => {
  fireEvent.change(screen.getByLabelText("Name or phone"), { target: { value: term } });
  fireEvent.click(screen.getByRole("button", { name: "Search every date" }));
};

beforeEach(() => { calls.find.length = 0; calls.access = { ok: true, viewer: "v-alpha", rank: 1 }; nav.refresh.mockReset(); });
afterEach(() => cleanup());

describe("BookingsView: answers out of order and stale access (H1–H6)", () => {
  it("H1 two overlapping every-date searches: the older answer arriving last is dropped", async () => {
    view(); await flush();
    await everyDate("anna");
    await act(async () => { calls.find[0].resolve(ok(["Anna"])); });
    const f = screen.getByRole("form", { name: "Search every date" });
    fireEvent.change(f.querySelector('input[name="q"]')!, { target: { value: "bob" } }); fireEvent.submit(f);
    fireEvent.change(f.querySelector('input[name="q"]')!, { target: { value: "carl" } }); fireEvent.submit(f);
    await act(async () => { calls.find[2].resolve(ok(["Carl Newer"])); });
    await act(async () => { calls.find[1].resolve(ok(["Bob Older"])); });
    expect(screen.queryByText("Bob Older")).toBeNull(); expect(screen.getByText("Carl Newer")).toBeTruthy();
  });

  it("H2 Back to one day while a search is on its way: its answer never appears", async () => {
    view(); await flush();
    await everyDate("anna"); await act(async () => { calls.find[0].resolve(ok(["Anna"])); });
    const f = screen.getByRole("form", { name: "Search every date" });
    fireEvent.change(f.querySelector('input[name="q"]')!, { target: { value: "late" } }); fireEvent.submit(f);
    fireEvent.click(screen.getByRole("button", { name: "Back to one day" }));
    await act(async () => { calls.find[1].resolve(ok(["Late Person"])); });
    expect(screen.queryByText("Late Person")).toBeNull(); expect(screen.queryByRole("form", { name: "Search every date" })).toBeNull();
  });

  it("H3 membership lost (checked on returning to the tab): the day's names and the results go", async () => {
    view(); await flush();
    calls.access = { ok: false, error: "not_member" };
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByText("Day Person")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/no longer have access to this club's bookings/);
  });

  it("H4 an answer obtained by another account: not shown, everything wiped", async () => {
    view(); await flush();
    await everyDate("anna");
    await act(async () => { calls.find[0].resolve(ok(["Other Account Person"], { viewer: "v-bravo" })); });
    expect(screen.queryByText("Other Account Person")).toBeNull(); expect(screen.queryByText("Day Person")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/another account/);
  });

  it("H5 a back/forward-cache restore hides the day's names until access is confirmed", async () => {
    view(); await flush();
    let release!: () => void; calls.access = new Promise((r) => { release = () => r({ ok: true, viewer: "v-alpha", rank: 1 }); }) as unknown;
    await act(async () => { const e = new Event("pageshow") as PageTransitionEvent; Object.defineProperty(e, "persisted", { value: true }); window.dispatchEvent(e); });
    expect(screen.queryByText("Day Person")).toBeNull();
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(screen.getByText("Day Person")).toBeTruthy());
  });

  it("H6 promoted while open: results wiped and the page is rendered again", async () => {
    view(); await flush();
    await everyDate("anna"); await act(async () => { calls.find[0].resolve(ok(["Anna"])); });
    calls.access = { ok: true, viewer: "v-alpha", rank: 2 };
    await act(async () => { window.dispatchEvent(new Event("focus")); await new Promise((r) => setTimeout(r, 0)); });
    expect(nav.refresh).toHaveBeenCalled(); expect(screen.queryByText("Anna")).toBeNull();
  });
});

// @vitest-environment jsdom
/** Review of #441 at 84c9c0d6: stale private information on an open page, and answers out of order.
 *  CustomersView with its server actions replaced by programmable promises. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: nav.refresh, push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
const defer = <T,>(): Deferred<T> => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };
const calls = vi.hoisted(() => ({ search: [] as { term: string; d: { resolve: (v: unknown) => void } }[], visits: [] as { key: string; d: { resolve: (v: unknown) => void } }[],
  access: { ok: true, viewer: "v-alpha", rank: 2 } as unknown }));
vi.mock("./actions", () => ({
  searchCustomers: (_s: string, term: string) => { const d = defer<unknown>(); calls.search.push({ term, d }); return d.promise; },
  customerVisits: (_s: string, key: string) => { const d = defer<unknown>(); calls.visits.push({ key, d }); return d.promise; },
  removeGuest: vi.fn(),
}));
vi.mock("../access", () => ({ accessNow: async () => calls.access }));

import { CustomersView } from "./CustomersView";

const cust = (name: string, key = `guest:${name.toLowerCase()}|`) => ({ customer_key: key, kind: "walk_in" as const, name, phone: null, bookings: 1, upcoming: 0, cancelled: 0,
  no_shows: 0, last_visit: null, next_visit: null, booked_min: 60, total_matches: 1 });
const ok = <T,>(rows: T[], extra: Partial<{ viewer: string; rank: number }> = {}) => ({ ok: true, rows, total: rows.length, viewer: "v-alpha", rank: 2, ...extra });
const view = () => render(<CustomersView slug="cedars" clubId="c1" timezone="Asia/Beirut" rank={2} viewer="v-alpha" initial={[cust("Initial Person")]} initialPage={1} initialFailed={false} />);
const searchFor = (term: string) => {
  const input = screen.getByPlaceholderText("Name or phone") as HTMLInputElement;
  fireEvent.change(input, { target: { value: term } });
  fireEvent.submit(input.closest("form")!);
};
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => { calls.search.length = 0; calls.visits.length = 0; calls.access = { ok: true, viewer: "v-alpha", rank: 2 }; nav.refresh.mockReset(); });
afterEach(() => cleanup());

describe("CustomersView: answers out of order and stale access (G1–G9)", () => {
  it("G1 two overlapping searches: the older answer arriving last is dropped", async () => {
    view(); await flush();
    searchFor("anna"); searchFor("bob");
    await act(async () => { calls.search[1].d.resolve(ok([cust("Bob Newer")])); });
    await act(async () => { calls.search[0].d.resolve(ok([cust("Anna Older")])); });
    expect(screen.queryByText("Anna Older")).toBeNull();
    expect(screen.getByText("Bob Newer")).toBeTruthy();
  });

  it("G2 Clear while a search is on its way: its answer never appears", async () => {
    view(); await flush();
    searchFor("anna"); await act(async () => { calls.search[0].d.resolve(ok([cust("Anna One")])); });
    searchFor("anna two");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await act(async () => { calls.search[1].d.resolve(ok([cust("Anna Late")])); });
    expect(screen.queryByText("Anna Late")).toBeNull();
    expect(screen.getByText("Initial Person")).toBeTruthy();
  });

  it("G3 a customer opened, then a new search: the late visits answer is dropped", async () => {
    view(); await flush();
    fireEvent.click(screen.getByRole("button", { name: "Initial Person" }));
    searchFor("zed");
    await act(async () => { calls.search[0].d.resolve(ok([cust("Zed")])); });
    await act(async () => { calls.visits[0].d.resolve(ok([{ booking_id: "b1", court: "Court Late", start_at: "2026-12-01T10:00:00Z", end_at: "2026-12-01T11:00:00Z",
      status: "confirmed", source: "staff", attendance: "arrived", price_cents: 3000, paid_cents: 3000, outstanding_cents: 0, refund_due_cents: 0, upcoming: false, total_matches: 1 }])); });
    expect(screen.queryByText("Court Late")).toBeNull();
  });

  it("G4 the role is removed while a search is on its way: everything goes, and the late answer cannot bring it back", async () => {
    view(); await flush();
    searchFor("anna"); await act(async () => { calls.search[0].d.resolve(ok([cust("Anna Shown")])); });
    searchFor("anna again");
    calls.access = { ok: false, error: "not_member" };
    await act(async () => { window.dispatchEvent(new Event("focus")); await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.getByRole("alert").textContent).toMatch(/no longer have access/);
    await act(async () => { calls.search[1].d.resolve(ok([cust("Anna Late")])); });
    expect(screen.queryByText("Anna Shown")).toBeNull(); expect(screen.queryByText("Anna Late")).toBeNull(); expect(screen.queryByText("Initial Person")).toBeNull();
  });

  it("G5 another account signed in meanwhile (same browser): the answer is not shown, everything is wiped", async () => {
    view(); await flush();
    searchFor("anna");
    await act(async () => { calls.search[0].d.resolve(ok([cust("Anna Other Account")], { viewer: "v-bravo" })); });
    expect(screen.queryByText("Anna Other Account")).toBeNull();
    expect(screen.queryByText("Initial Person")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/opened by another account/);
  });

  it("G6 demoted while the page is open (no click): results wiped, the page is rendered again, the manager control is gone", async () => {
    view(); await flush();
    searchFor("walk"); await act(async () => { calls.search[0].d.resolve(ok([cust("Walk In")])); });
    fireEvent.click(screen.getByRole("button", { name: "Walk In" }));
    await act(async () => { calls.visits[0].d.resolve(ok([])); });
    expect(screen.getByText(/Remove this customer/)).toBeTruthy();
    calls.access = { ok: true, viewer: "v-alpha", rank: 1 };
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await new Promise((r) => setTimeout(r, 0)); });
    expect(nav.refresh).toHaveBeenCalled();
    expect(screen.queryByText("Walk In")).toBeNull();
    expect(screen.queryByText(/Remove this customer/)).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/role at this club changed/);
  });

  it("G7 an answer carrying a lower rank than the page: dropped and the page renders again", async () => {
    view(); await flush();
    searchFor("walk");
    await act(async () => { calls.search[0].d.resolve(ok([cust("Walk In")], { rank: 1 })); });
    expect(screen.queryByText("Walk In")).toBeNull();
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("G8 a back/forward-cache restore: the results are wiped and nothing shows until access is confirmed again", async () => {
    view(); await flush();
    searchFor("anna"); await act(async () => { calls.search[0].d.resolve(ok([cust("Anna Shown")])); });
    let release!: () => void; calls.access = new Promise((r) => { release = () => r({ ok: true, viewer: "v-alpha", rank: 2 }); }) as unknown;
    const { accessNow } = await import("../access"); void accessNow;
    await act(async () => { const e = new Event("pageshow") as PageTransitionEvent; Object.defineProperty(e, "persisted", { value: true }); window.dispatchEvent(e); });
    expect(screen.queryByText("Anna Shown")).toBeNull();
    expect(screen.queryByText("Initial Person")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Checking your access/);
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(screen.getByText("Initial Person")).toBeTruthy());
    expect(screen.queryByText("Anna Shown")).toBeNull();
  });

  it("G9 the check that cannot reach the server changes nothing; the next answer is still judged", async () => {
    view(); await flush();
    searchFor("anna"); await act(async () => { calls.search[0].d.resolve(ok([cust("Anna Shown")])); });
    calls.access = Promise.reject(new Error("offline")) as unknown; (calls.access as Promise<unknown>).catch(() => {});
    await act(async () => { window.dispatchEvent(new Event("focus")); await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.getByText("Anna Shown")).toBeTruthy();
  });
});

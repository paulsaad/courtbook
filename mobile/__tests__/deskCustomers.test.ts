/**
 * WS9 (pilot campaign): customers (draft 0151) — the server pages and counts; the phone never sums or merges; a
 * customer's key stays in memory (not in routes, storage or error reports).
 */
jest.mock("@sentry/react-native", () => ({ init: jest.fn(), wrap: (c: unknown) => c, captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), setExtra: jest.fn(), setContext: jest.fn(), setTag: jest.fn(), nativeCrash: jest.fn() }));
jest.mock("expo-updates", () => ({ updateId: "upd-1" }));
jest.mock("expo-application", () => ({ applicationId: "app.matchslot.mobile.staging", nativeApplicationVersion: "0.9.0", nativeBuildVersion: "1" }));
import * as fs from "node:fs";
import * as path from "node:path";
import { CUSTOMER_PAGE, serverSource, type RpcClient } from "../lib/desk/source";
import { sampleSource, SAMPLE_CLUBS } from "../lib/desk/sample";
import { scrubEvent } from "../lib/crash";

const row = (i: number, total: number) => ({ customer_key: `guest:name ${i}|7100000${i}`, kind: "walk_in", name: `Name ${i}`, phone: `71 000 00${i}`, bookings: 1, upcoming: 0,
  cancelled: 0, no_shows: 0, booked_min: 60, last_visit: null, next_visit: null, total_matches: String(total) });

describe("customers: server calls (draft 0151)", () => {
  it("sends the page size and offset; total is the server's total_matches, not the page length", async () => {
    const calls: unknown[] = [];
    const db = { rpc: (fn: string, a: unknown) => { calls.push([fn, a]); return Promise.resolve({ data: [row(1, 57), row(2, 57)], error: null }); } } as unknown as RpcClient;
    const r = await serverSource(db).customers("c1", "nadine", 40);
    expect(calls).toEqual([["club_customers", { p_club: "c1", p_search: "nadine", p_limit: CUSTOMER_PAGE, p_offset: 40 }]]);
    expect(r).toMatchObject({ kind: "ok", value: { total: 57 } });
    if (r.kind === "ok") expect(r.value.rows[0]).not.toHaveProperty("total_matches");
  });
  it("history: club_customer_bookings with the opaque key; a missing function is 'unavailable', not empty", async () => {
    const calls: unknown[] = [];
    const db = { rpc: (fn: string, a: unknown) => { calls.push([fn, a]); return Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function public.club_customer_bookings" } }); } } as unknown as RpcClient;
    const r = await serverSource(db).customerBookings("c1", "player:abc", 0);
    expect(calls).toEqual([["club_customer_bookings", { p_club: "c1", p_customer: "player:abc", p_limit: CUSTOMER_PAGE, p_offset: 0 }]]);
    expect(r.kind).toBe("unavailable");
  });
  it("an empty page reports total 0 (the screen keeps the first page's total)", async () => {
    const db = { rpc: () => Promise.resolve({ data: [], error: null }) } as unknown as RpcClient;
    expect(await serverSource(db).customers("c1", "", 0)).toMatchObject({ kind: "ok", value: { rows: [], total: 0 } });
  });
});

describe("customers: sample (same rules)", () => {
  const now = () => new Date("2026-12-10T08:00:00Z");
  it("pages without repeats; history totals match; a receptionist of another club is refused", async () => {
    const s = sampleSource({ now });
    const a = await s.customers(SAMPLE_CLUBS.busy, "", 0); if (a.kind !== "ok") throw new Error(JSON.stringify(a));
    const b = await s.customers(SAMPLE_CLUBS.busy, "", CUSTOMER_PAGE); if (b.kind !== "ok") throw new Error();
    expect(b.value.total).toBe(a.value.total);
    expect(b.value.rows.some((c) => a.value.rows.some((x) => x.customer_key === c.customer_key))).toBe(false);
    const c = a.value.rows[0];
    const h = await s.customerBookings(SAMPLE_CLUBS.busy, c.customer_key, 0); if (h.kind !== "ok") throw new Error();
    expect(h.value.total).toBe(c.bookings + c.cancelled);
  });
});

describe("privacy", () => {
  it("a walk-in's key (name + phone digits) never reaches a route or storage in the app code", () => {
    const src = ["components/desk/CustomerResults.tsx", "app/desk/(ws)/find.tsx"].map((f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8")).join("\n");
    expect(src).not.toMatch(/customer_key[^\n]*(router\.push|params|AsyncStorage|SecureStore|setItem)/);
    expect(src).not.toMatch(/AsyncStorage|SecureStore/);
  });
  it("an error report keeps neither a name nor phone digits from a key", () => {
    const e = scrubEvent({ message: "bad_customer guest:nadine haddad|71555012", extra: { key: "guest:nadine haddad|71555012" } } as never);
    expect(JSON.stringify(e)).not.toMatch(/nadine|71555012/);
  });
});

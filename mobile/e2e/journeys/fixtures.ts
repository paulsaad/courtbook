import type React from "react";
/** IDs of e2e/journeys/seed.sql, and small helpers shared by journeys. */
import { Alert } from "react-native";
import { createHmac } from "node:crypto";
import { realFetch } from "./localSupabase";

export const F = {
  A: "a0000000-0000-4000-8000-00000000000a",
  B: "b0000000-0000-4000-8000-00000000000b",
  S: "50000000-0000-4000-8000-000000000005",
  club: "c0000000-0000-4000-8000-00000000000c",
  bookingA: "a1000000-0000-4000-8000-0000000000a1",
  bookingA2: "a2000000-0000-4000-8000-0000000000a2",
  bookingB: "b1000000-0000-4000-8000-0000000000b1",
  C: "cc000000-0000-4000-8000-0000000000cc",
  D: "dd000000-0000-4000-8000-0000000000dd",
  bookingA3: "a3000000-0000-4000-8000-0000000000a3",
  bookingA4: "a4000000-0000-4000-8000-0000000000a4",
  bookingA5: "a5000000-0000-4000-8000-0000000000a5",
  gameOpen: "90000000-0000-4000-8000-0000000000f1",
  gameApproval: "90000000-0000-4000-8000-0000000000f2",
  gameCourtLost: "90000000-0000-4000-8000-0000000000f3",
} as const;

/** Renders one screen the way the app does (safe area, a fresh query cache: a fresh screen visit). */
/** `client`: reuse a cache (perf navigation: coming back to a screen, as the app's one QueryClient does). */
export async function show(el: React.ReactElement, params: Record<string, unknown> = {}, client?: unknown) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { render } = require("@testing-library/react-native");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { SafeAreaProvider } = require("react-native-safe-area-context");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("./nav").setParams(params);
  const qc = client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const metrics = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
  const R = require("react");
  const r = await render(R.createElement(SafeAreaProvider, { initialMetrics: metrics }, R.createElement(QueryClientProvider, { client: qc }, el)));
  return { qc, ...r };
}

/** Every alert the screen raises in this test, answered with the given button text (null: dismissed). */
export function alerts(answer: (title: string) => string | null) {
  const seen: { title: string; message?: string }[] = [];
  jest.spyOn(Alert, "alert").mockImplementation((title, message, buttons) => {
    seen.push({ title: String(title), message: message ?? undefined });
    const want = answer(String(title));
    const b = buttons?.find((x) => x.text === want);
    if (b) b.onPress?.(); else (buttons?.find((x) => x.style === "cancel")?.onPress ?? (() => {}))();
  });
  return seen;
}

/** Waits until the database satisfies `ok` (the app's write is asynchronous). */
export async function dbUntil<T>(path: string, ok: (rows: T[]) => boolean, ms = 10000): Promise<T[]> {
  let rows: T[] = [];
  for (const until = Date.now() + ms; Date.now() < until;) { rows = await dbRows<T>(path); if (ok(rows)) return rows; await new Promise((r) => setTimeout(r, 120)); }
  return rows;
}

/** The person's answer to the next native alert: presses the button with this text. Returns the alert shown. */
export function alertChoice(text: string) {
  let shown: { title: string; message?: string } | null = null;
  jest.spyOn(Alert, "alert").mockImplementation((title, message, buttons) => {
    shown = { title: String(title), message: message ?? undefined };
    buttons?.find((b) => b.text === text)?.onPress?.();
  });
  return () => shown;
}

function serviceToken(): string {
  const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64({ role: "service_role", iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600 });
  return `${head}.${body}.${createHmac("sha256", env.API_JWT_SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
/** Rows as the database holds them (service role through the local API; for assertions only, never a phone's view). */
export async function dbRows<T = Record<string, unknown>>(path: string): Promise<T[]> {
  const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
  const t = serviceToken();
  const r = await realFetch(`${env.API_URL}/rest/v1/${path}`, { headers: { apikey: t, Authorization: `Bearer ${t}` } });
  return (await r.json()) as T[];
}

/** The booking's status as the database holds it (service role through the local API; never a phone's view). */
export async function dbStatus(id: string, want?: string, ms = 8000): Promise<string | null> {
  const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64({ role: "service_role", iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600 });
  const token = `${head}.${body}.${createHmac("sha256", env.API_JWT_SECRET).update(`${head}.${body}`).digest("base64url")}`;
  // with `want`: waits (up to ms) for the database to reach that status, then returns what it holds
  let last: string | null = null;
  for (const until = Date.now() + (want ? ms : 0); ;) {
    const r = await realFetch(`${env.API_URL}/rest/v1/bookings?id=eq.${id}&select=status`, { headers: { apikey: token, Authorization: `Bearer ${token}` } });
    last = ((await r.json()) as { status: string }[])[0]?.status ?? null;
    if (!want || last === want || Date.now() > until) return last;
    await new Promise((res) => setTimeout(res, 100));
  }
}

/** The phone's network as NetInfo reports it, fed to the app's REAL connectivity reader (lib/connectivityLive). */
export const net = {
  online: () => { set(true); },
  offline: () => { set(false); },
};
/** The whole phone goes on or off line together: NetInfo's report to the app's connectivity reader, React Query's
 *  online state, and the requests themselves (they fail like a lost connection while off). */
function set(up: boolean) {
  const { connectivity } = jest.requireActual("../../lib/connectivityLive");
  connectivity.report({ isConnected: up, isInternetReachable: up });
  const { onlineManager } = jest.requireActual("@tanstack/react-query");
  onlineManager.setOnline(up);
  jest.requireActual("./localSupabase").setNetwork(up);
}

/**
 * A tap on a Pressable found by testID. In this renderer a press fired on the Pressable's own host view is not always
 * delivered (seen with radio rows and the chat send button); a press on its first child is, exactly as a finger would
 * land on the content. Falls back to the element itself.
 */
export async function tap(el: { children?: unknown[] }): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { fireEvent, within } = require("@testing-library/react-native");
  // the first text inside (where a finger lands on a row or a chip), else the first child, else the element
  const label = within(el).queryAllByText(/\S/)[0];
  const child = el.children?.find((c) => c && typeof c === "object");
  await fireEvent.press(label ?? child ?? el);
}

/** All text on screen (for failure evidence; never asserted on as a whole). */
export function texts(): string[] {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { screen } = require("@testing-library/react-native");
  const out: string[] = []; const walk = (n: unknown): void => { if (typeof n === "string") out.push(n); else if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === "object" && "children" in (n as object)) walk((n as { children: unknown }).children); };
  walk(screen.toJSON()); return out;
}

/** Inserts rows as the service (bulk fixtures for load tests; never what a phone can do). */
export async function serviceInsert(table: string, rows: object[]) {
  const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
  const t = serviceToken();
  for (let i = 0; i < rows.length; i += 200) {
    const r = await realFetch(`${env.API_URL}/rest/v1/${table}`, { method: "POST", headers: { apikey: t, Authorization: `Bearer ${t}`, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(rows.slice(i, i + 200)) });
    if (!r.ok) throw new Error(`serviceInsert ${table}: ${r.status} ${await r.text()}`);
  }
}

/** Updates rows as the service (a club changing its prices, a sweeper expiring holds): never a phone's view. */
export async function serviceUpdate(table: string, filter: string, patch: object) {
  const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
  const t = serviceToken();
  const r = await realFetch(`${env.API_URL}/rest/v1/${table}?${filter}`, { method: "PATCH", headers: { apikey: t, Authorization: `Bearer ${t}`, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(patch) });
  if (!r.ok) throw new Error(`serviceUpdate ${table}: ${r.status} ${await r.text()}`);
}

export async function serviceDelete(table: string, filter: string) {
  const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
  const t = serviceToken();
  const r = await realFetch(`${env.API_URL}/rest/v1/${table}?${filter}`, { method: "DELETE", headers: { apikey: t, Authorization: `Bearer ${t}`, Prefer: "return=minimal" } });
  if (!r.ok) throw new Error(`serviceDelete ${table}: ${r.status} ${await r.text()}`);
}

/**
 * A statement on the LOCAL test database itself, for tables the API never exposes (photo tables): the local socket as
 * the postgres OS user, like the seeds. Refuses unless the journey's API is this machine's.
 */
export function localSql(sql: string) {
  const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
  if (!/^http:\/\/127\.0\.0\.1:/.test(env.API_URL)) throw new Error("localSql: not the local test database");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("node:child_process").execFileSync("sudo", ["-u", "postgres", "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", "courtbook_api", "-c", sql]);
}

/**
 * End a court's stale holds as the DATABASE does (0134: expire_stale_holds is internal; no client or service role may
 * call it, every in-database caller holds the court first). On the local test database, as its owner. The uuid is
 * checked so nothing but an id reaches the statement.
 */
export function expireHolds(court: string) {
  if (!/^[0-9a-f-]{36}$/i.test(court)) throw new Error("expireHolds: not a court id");
  localSql(`select expire_stale_holds('${court}')`);
}

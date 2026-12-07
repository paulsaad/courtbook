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
} as const;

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
  online: () => { const { connectivity } = jest.requireActual("../../lib/connectivityLive"); connectivity.report({ isConnected: true, isInternetReachable: true }); },
  offline: () => { const { connectivity } = jest.requireActual("../../lib/connectivityLive"); connectivity.report({ isConnected: false, isInternetReachable: false }); },
};

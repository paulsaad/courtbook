/**
 * The app's `supabase` module for journeys: a REAL supabase-js client on the local test API, signed in as one synthetic
 * account at a time with a token signed like Supabase Auth's (no Auth server runs locally). `signIn(id)` switches the
 * account as a phone would; `useSession` follows it.
 */
import { createHmac, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
// jest-expo replaces fetch with React Native's XMLHttpRequest polyfill (no network in jest); journeys need real HTTP to
// the local API, so the client uses undici's fetch (Node's own implementation).
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const realFetch: typeof fetch = require("undici").fetch;

const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
export function jwt(claims: Record<string, unknown>): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64({ iat: now, exp: now + 3600, aud: "authenticated", ...claims });
  return `${head}.${body}.${createHmac("sha256", env.API_JWT_SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });
let current: { id: string | null; token: string; client: SupabaseClient } = { id: null, token: ANON, client: make(ANON) };
function make(token: string) {
  return createClient(env.API_URL, ANON, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: realFetch, headers: { Authorization: `Bearer ${token}` } } });
}
const listeners = new Set<() => void>();
export function signIn(id: string | null) {
  const token = id ? jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: randomUUID() }) : ANON;
  current = { id, token, client: make(token) };
  for (const l of listeners) l();
}
export const currentUser = () => current.id;
export const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
const auth = {
  getSession: async () => ({ data: { session: current.id ? { access_token: current.token, user: { id: current.id } } : null }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  refreshSession: async () => ({ data: { session: null }, error: null }),
};
export const supabase = new Proxy({} as SupabaseClient, {
  get: (_t, k) => (k === "auth" ? auth : ((v: unknown) => (typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(current.client) : v))((current.client as unknown as Record<string | symbol, unknown>)[k])),
});

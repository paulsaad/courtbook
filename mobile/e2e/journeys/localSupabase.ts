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
const undiciFetch: typeof fetch = require("undici").fetch;
/**
 * The local API, fetched with node:http and the whole body buffered. Under jest-expo, undici delivers the status but never
 * finishes reading bodies of more than about 1 MB (perf campaign, 7 Dec: club_day_slots for 100 clubs is 8.8 MB; the
 * read hung for 200 s although node answers in 2.5 s). Only http://127.0.0.1 is ever fetched (env.js refuses the rest).
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const http = require("node:http") as typeof import("node:http");
export const realFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  if (u.protocol !== "http:" || u.hostname !== "127.0.0.1") return undiciFetch(input, init);
  const headers: Record<string, string> = {};
  new (require("undici").Headers)(init?.headers ?? (input instanceof Request ? input.headers : undefined)).forEach((v: string, k: string) => { headers[k] = v; });
  const body = init?.body == null ? null : typeof init.body === "string" ? init.body : Buffer.from(init.body as ArrayBuffer);
  if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const res = await new Promise<import("node:http").IncomingMessage & { buf: Buffer }>((ok, no) => {
    const rq = http.request(u, { method: init?.method ?? "GET", headers }, (r) => {
      const parts: Buffer[] = []; r.on("data", (c: Buffer) => parts.push(c)); r.on("end", () => ok(Object.assign(r, { buf: Buffer.concat(parts) }))); r.on("error", no);
    });
    rq.on("error", no); init?.signal?.addEventListener?.("abort", () => { rq.destroy(); no(new DOMException("Aborted", "AbortError")); });
    if (body != null) rq.write(body); rq.end();
  });
  const h = new (require("undici").Headers)();
  for (const [k, v] of Object.entries(res.headers)) if (v != null) h.set(k, Array.isArray(v) ? v.join(", ") : String(v));
  const text = res.buf.toString("utf8"); const status = res.statusCode ?? 0;
  return { ok: status >= 200 && status < 300, status, statusText: res.statusMessage ?? "", headers: h, url: u.toString(), redirected: false, type: "basic",
    text: async () => text, json: async () => JSON.parse(text), arrayBuffer: async () => res.buf.buffer.slice(res.buf.byteOffset, res.buf.byteOffset + res.buf.byteLength),
    blob: async () => { throw new Error("blob() not supported by the journey fetch"); }, clone() { return this; }, body: null, bodyUsed: false } as unknown as Response;
}) as typeof fetch;
/** The phone's network for the app under test: off → every request fails like a lost connection (journeys' net.offline). */
let networkUp = true;
export const setNetwork = (up: boolean) => { networkUp = up; };
/** Every request the app under test made (path only, no headers or bodies): request counts for performance checks. */
export const requests: string[] = [];
/** The same requests with method and query (no headers or bodies): duplicate-request detection in the perf journeys. */
/** Requests sent and not yet answered (perf: "network idle" = every answer arrived). */
export const inFlight = { n: 0 };
export const calls: { method: string; url: string; at: number; body: string; bytes: number; ms: number }[] = [];
const phoneFetch: typeof fetch = (input, init) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  requests.push(u.pathname);
  const call = { method: (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase(), url: u.pathname + u.search, at: Date.now(),
    body: typeof init?.body === "string" ? init.body : "", bytes: 0, ms: 0 };
  calls.push(call);
  if (!networkUp) return Promise.reject(new TypeError("Network request failed"));
  inFlight.n++;
  return realFetch(input, init).finally(() => { inFlight.n--; }).then(async (res) => {
    // perf campaign: bytes received and time to the answer (the body is buffered by realFetch; text() is cheap)
    try { call.bytes = Buffer.byteLength(await res.clone().text()); } catch { /* not measurable */ }
    call.ms = Date.now() - call.at;
    return res;
  });
};

const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
export function jwt(claims: Record<string, unknown>): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64({ iat: now, exp: now + 3600, aud: "authenticated", ...claims });
  return `${head}.${body}.${createHmac("sha256", env.API_JWT_SECRET).update(`${head}.${body}`).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });
let current: { id: string | null; token: string; client: SupabaseClient; email?: string } = { id: null, token: ANON, client: make(ANON) };
function make(token: string) {
  // db.retry false: as the app's own client (lib/supabase.ts, WS9 8 Dec), one retry layer for reads (React Query's)
  return createClient(env.API_URL, ANON, { db: { retry: false }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: phoneFetch, headers: { Authorization: `Bearer ${token}` } } });
}
const listeners = new Set<() => void>();
/** `email`: the signed-in account's email as the session reports it (13 Dec: the fault gate reads it). */
export function signIn(id: string | null, email?: string) {
  const token = id ? jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: randomUUID() }) : ANON;
  current = { id, token, client: make(token), email };
  for (const l of listeners) l();
}
export const currentUser = () => current.id;
/** The live client's open Realtime channels (perf journeys: listeners left behind). */
export const channels = () => current.client.getChannels().length;
export const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
const auth = {
  getSession: async () => ({ data: { session: current.id ? { access_token: current.token, user: { id: current.id, ...(current.email ? { email: current.email } : {}) } } : null }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
  refreshSession: async () => ({ data: { session: null }, error: null }),
};
export const supabase = new Proxy({} as SupabaseClient, {
  get: (_t, k) => (k === "auth" ? auth : ((v: unknown) => (typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(current.client) : v))((current.client as unknown as Record<string | symbol, unknown>)[k])),
});

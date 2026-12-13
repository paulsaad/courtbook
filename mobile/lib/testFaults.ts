import type { Attempt, Lookup, ReserveResult } from "./reserve";
import { installedVariant } from "./appIdentity";
import type { supabase as Client } from "./supabase";

/**
 * Test builds only: make the next reservations lose their connection on purpose, so the
 * unresolved-reservation flow can be tested on a phone without racing airplane mode.
 *
 *   answer-lost  — the reservation IS sent to the database and handled normally (one booking, the
 *                  usual checks); the app then throws the answer away, as if the connection had
 *                  dropped after the database committed. Lookups by token get "no answer".
 *   request-lost — nothing is sent; the app reports "no answer", as if the connection had dropped
 *                  before the request left. Lookups by token get "no answer".
 *
 * While a fault is on, nothing reaches the database except the one real reservation request in
 * answer-lost. Turning the fault off lets lookups through, which settles the reservation the usual
 * way. Never in a store build (unavailable, and setFault refuses); kept in memory only, so
 * closing the app always turns it off.
 *
 * 13 Dec (Paul: fixture-only, excluded from production, explicitly gated, synthetic accounts and clubs only):
 *  - offered only in the STAGING app (installed variant), no longer in the live app's preview channel;
 *  - a fault acts only for a dfx-090 fixture account (id df09…, sign-in email @courtbook.test, a reserved test domain
 *    that cannot receive mail) at a dfx-090 fixture club (clubs.fixture_generation dfx-090-…, set by the server's fixture
 *    workflow only), both read
 *    fresh at the moment of the reservation. Anywhere else the reservation is sent normally and its answer kept;
 *  - lookups are held back only for the attempts the fault actually acted on.
 */
export type Fault = "off" | "answer-lost" | "request-lost";

export const FAULT_LABEL: Record<Fault, string> = {
  off: "Off",
  "answer-lost": "Answer lost",
  "request-lost": "Request lost",
};

// The staging app only (never the live app, whatever its update channel; never a store build).
let available = installedVariant === "staging";
let fault: Fault = "off";
/** Why the last fault did not act (shown under the switch), or null. */
let refusal: string | null = null;
const acted = new Set<string>();   // tokens of the attempts a fault acted on

/** The dfx-090 club fixture's account ids (.github/scripts/club-fixture-090/accounts.mjs accountsOf). */
export const FIXTURE_ACCOUNT_ID = /^df09\d{2}00-0000-4000-8000-0000000000\d{2}$/;
export type Gate = (clubId: string) => Promise<{ ok: true } | { ok: false; why: "account" | "club" }>;
const realGate: Gate = async (clubId) => {
  // loaded only when a fault is on and a reservation is made (keeps this module free of the database settings)
  const { supabase } = require("./supabase") as { supabase: typeof Client };
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  // Main 13 Dec: a dfx-090 fixture account (id df09<gen>00-0000-4000-8000-0000000000<n>, email @courtbook.test) ...
  if (!FIXTURE_ACCOUNT_ID.test(user?.id ?? "") || !/@courtbook\.test$/i.test(user?.email ?? "")) return { ok: false, why: "account" };
  // ... at a dfx-090 fixture club (fixture_generation dfx-090-…, set by the server's fixture workflow only)
  const { data: club, error } = await supabase.from("clubs").select("fixture_generation").eq("id", clubId).maybeSingle();
  if (error || !/^dfx-090-/.test(club?.fixture_generation ?? "")) return { ok: false, why: "club" };
  return { ok: true };
};
let gate: Gate = realGate;
export const REFUSAL_WORDS = {
  account: "Not applied: this account is not a test fixture account. The reservation was sent normally.",
  club: "Not applied: this club is not a test fixture club. The reservation was sent normally.",
} as const;
export const faultRefusal = () => refusal;
const listeners = new Set<() => void>();

export const faultsAvailable = () => available;
export const currentFault = () => fault;
export function subscribeFault(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function setFault(f: Fault): boolean {
  if (!available && f !== "off") return false;
  fault = f;
  refusal = null;
  if (f === "off") acted.clear();
  listeners.forEach((l) => l());
  return true;
}

const noAnswer = (message: string): ReserveResult => ({ kind: "uncertain", failure: { kind: "network", message } });

export async function withReserveFault(real: (a: Attempt) => Promise<ReserveResult>, a: Attempt): Promise<ReserveResult> {
  if (fault === "off" || !available) return real(a);
  let g: Awaited<ReturnType<Gate>>;
  try { g = await gate(a.clubId); } catch { g = { ok: false, why: "club" }; }
  if (!g.ok) { refusal = REFUSAL_WORDS[g.why]; listeners.forEach((l) => l()); return real(a); }
  acted.add(a.token);
  if (fault === "request-lost") return noAnswer("Test: request lost before it was sent");
  if (fault === "answer-lost") {
    await real(a); // really sent, really handled by the database; the answer is then dropped
    return noAnswer("Test: answer lost after the database handled the request");
  }
  return real(a);
}

export async function withLookupFault(real: (token: string) => Promise<Lookup>, token: string): Promise<Lookup> {
  if (fault !== "off" && acted.has(token)) return { kind: "unreachable" };
  return real(token);
}

/** Tests only. */
export function __setFaultsAvailableForTests(v: boolean) { available = v; if (!v) { fault = "off"; acted.clear(); } }
/** Tests only. */
export function __setGateForTests(g: Gate | null) { gate = g ?? realGate; }

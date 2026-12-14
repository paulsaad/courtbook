import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { ChunkedSecureStore } from "../secureStorage";
import type { RawKV } from "./durableStore";
import { useSession } from "../session";
import { supabase } from "../supabase";
import { TEST_BUILD } from "../testBuild";
import { deskScope, isAccessRefusal, resolveClub } from "./access";
import type { sampleSource } from "./sample";
import { loadSample } from "./sampleBundle";
import { serverSource, type DeskSource, type RpcClient } from "./source";
import { forgetAllWalkIns, type KV } from "./walkIn";
import type { Membership } from "./types";

/**
 * The club workspace's state: which source answers (the server, or the labelled sample in test builds), the
 * account's memberships read FRESH from the server at entry, the selected club, and the scope every cached desk read
 * and every unconfirmed walk-in is stored under (one account at one club).
 *
 * Rules (Main's native contract §1 and §4):
 *  - club mode exists only while the server lists a membership; a membership is never remembered across launches;
 *  - every refusal that means "not staff" re-reads the memberships and leaves a club the account no longer has;
 *  - on sign-out or another account, the selection, the desk cache and every unconfirmed walk-in are dropped.
 */
type Ctx = {
  source: DeskSource;
  account: string | null;
  memberships: Membership[] | null;      // null: not known yet or unavailable
  membershipsState: "loading" | "ok" | "unavailable" | "error";
  membershipsReason: string | null;
  club: Membership | null;
  scope: string | null;
  selectClub(id: string | null): void;
  useSample: boolean;
  /** The sample club can be opened in this build (development or emulator bundle, test build). Never in a release. */
  sampleAvailable: boolean;
  setUseSample(v: boolean): void;
  /** Call with any error from a desk call: access refusals re-read the memberships (and may leave the club). */
  onRefusal(error: unknown): void;
};

const DeskContext = createContext<Ctx | null>(null);

/** Unconfirmed walk-ins are kept in the phone's secure storage, with an index so sign-out can find them all. */
const INDEX = "matchslot.desk.index";
const memory = new Map<string, string>();
export const deskKV: KV & { keys(): Promise<string[]> } = Platform.OS === "web"
  ? { async get(k) { return memory.get(k) ?? null; }, async set(k, v) { memory.set(k, v); }, async del(k) { memory.delete(k); }, async keys() { return [...memory.keys()]; } }
  : {
    async get(k) { return ChunkedSecureStore.getItem(k); },
    async set(k, v) {
      await ChunkedSecureStore.setItem(k, v);
      const idx = new Set<string>(JSON.parse((await ChunkedSecureStore.getItem(INDEX)) ?? "[]"));
      if (!idx.has(k)) { idx.add(k); await ChunkedSecureStore.setItem(INDEX, JSON.stringify([...idx])); }
    },
    async del(k) {
      await ChunkedSecureStore.removeItem(k);
      const idx = new Set<string>(JSON.parse((await ChunkedSecureStore.getItem(INDEX)) ?? "[]"));
      if (idx.delete(k)) await ChunkedSecureStore.setItem(INDEX, JSON.stringify([...idx]));
    },
    async keys() { return JSON.parse((await ChunkedSecureStore.getItem(INDEX)) ?? "[]"); },
  };

/**
 * Unconfirmed desk payments (payments.ts, durableStore.ts): each value is one small key of the platform's secure
 * store, so a damaged or missing part is SEEN (durableStore checks it), never mistaken for "nothing stored".
 * Exceptions propagate: the payment code fails closed on them. Web (screenshots only): memory.
 */
const paymentMemory = new Map<string, string>();
export const paymentKV: RawKV = Platform.OS === "web"
  ? { async get(k) { return paymentMemory.get(k) ?? null; }, async set(k, v) { paymentMemory.set(k, v); }, async del(k) { paymentMemory.delete(k); } }
  : { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v), del: (k) => SecureStore.deleteItemAsync(k) };

let sampleSingleton: ReturnType<typeof sampleSource> | null = null;
const server = serverSource(supabase as unknown as RpcClient);

export function DeskProvider({ children, forceSample = false }: { children: ReactNode; forceSample?: boolean }) {
  const session = useSession();
  const qc = useQueryClient();
  const account = session.status === "signed-in" ? session.session.user.id : null;
  const [useSample, setUseSample] = useState(forceSample);
  const [selected, setSelected] = useState<string | null>(null);
  // the sample exists only where it was bundled (development and emulator bundles; never a release bundle) AND the
  // build is a test build or forces it; anywhere else the real server answers, whatever the toggle says
  const sampleAllowed = loadSample !== null && (TEST_BUILD || forceSample);
  const source: DeskSource = useSample && sampleAllowed && loadSample ? (sampleSingleton ??= loadSample()) : server;
  // a sample workspace needs no sign-in (it never talks to a server); the real one needs the account
  const owner = source.origin === "sample" ? "sample" : account;

  // account changed (sign-out, another account, expiry): drop the selection and every unconfirmed walk-in now
  const prev = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (prev.current !== undefined && prev.current !== account) {
      setSelected(null);
      void forgetAllWalkIns(deskKV);
      qc.removeQueries({ queryKey: ["desk"] });
    }
    prev.current = account;
  }, [account, qc]);

  // back from the background (another app, the phone locked): everything the desk shows may have changed at the club
  // (other receptionists, the website, players). Re-read it all, memberships first, instead of showing old figures.
  useEffect(() => {
    let last = AppState.currentState;
    const sub = AppState.addEventListener("change", (next) => {
      if (/inactive|background/.test(String(last)) && next === "active") void qc.invalidateQueries({ queryKey: ["desk"] });
      last = next;
    });
    return () => sub.remove();
  }, [qc]);

  const q = useQuery({
    queryKey: ["desk", owner, source.origin, "memberships"],
    enabled: !!owner,
    staleTime: 0,               // re-read at every entry: a rank is never cached as permission
    gcTime: 0,
    queryFn: () => source.memberships(),
  });
  const read = q.data;
  const memberships = read?.kind === "ok" ? read.value : null;
  const club = resolveClub(memberships, selected);
  // Review round 2 (item 7) and final review (item 3): what this account may still see is exactly the (club, rank)
  // pairs of the latest SUCCESSFUL membership read. Every desk read is keyed by club AND rank (deskKey), so:
  //  - a revoked membership: every cached read of that club is dropped at once;
  //  - a demotion (manager → receptionist): every read made at the higher rank (reports, money totals, team) is dropped
  //    at once, and the screens ask again at the new rank, which the server answers or refuses;
  //  - an in-flight response or a late write (a request or mutation started before the change, completing after it)
  //    lands under the old key: the cache guard below removes it the moment it is added, so it is never shown.
  // A failed read changes nothing (the desk is closed meanwhile anyway).
  const allowed = memberships ? memberships.map((m) => `${m.club_id}:${m.rank}`).sort().join(",") : null;
  const allowedRef = useRef<{ owner: string | null; origin: string; set: Set<string> | null }>({ owner, origin: source.origin, set: null });
  allowedRef.current = { owner, origin: source.origin, set: allowed === null ? allowedRef.current.set : new Set(allowed ? allowed.split(",") : []) };
  const stale = (k: readonly unknown[]) => {
    const a = allowedRef.current;
    return a.set !== null && k[0] === "desk" && k[1] === a.owner && k[2] === a.origin && k[3] === "club" && !a.set.has(`${String(k[4])}:${String(k[5])}`);
  };
  useEffect(() => {
    if (allowed === null) return;
    qc.removeQueries({ queryKey: ["desk", owner, source.origin, "club"], predicate: (x) => stale(x.queryKey) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, owner, source.origin, qc]);
  useEffect(() => {
    const cache = qc.getQueryCache();
    return cache.subscribe((ev) => {
      if ((ev.type === "added" || ev.type === "updated") && stale(ev.query.queryKey)) queueMicrotask(() => cache.remove(ev.query));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc]);
  const value = useMemo<Ctx>(() => ({
    source,
    account: owner,
    memberships,
    membershipsState: q.isLoading ? "loading" : read?.kind === "ok" ? "ok" : read?.kind === "unavailable" ? "unavailable" : read ? "error" : "loading",
    membershipsReason: read?.kind === "unavailable" ? read.reason : read?.kind === "error" ? read.message : null,
    club,
    scope: owner && club ? deskScope(owner, club.club_id) : null,
    selectClub: (id) => { setSelected(id); qc.removeQueries({ queryKey: ["desk", owner, source.origin, "club"] }); },
    useSample: source.origin === "sample",
    sampleAvailable: sampleAllowed,
    setUseSample: (v) => { setSelected(null); setUseSample(v); },
    // a refusal means the access may have changed: always a NEW read, even while an older one is still in flight
    // (its answer predates the refusal and is discarded), so a club the account lost cannot reappear from it (WS6 I2)
    onRefusal: (e) => {
      if (!isAccessRefusal(e)) return;
      const key = ["desk", owner, source.origin, "memberships"];
      void qc.cancelQueries({ queryKey: key, exact: true }).then(() => qc.refetchQueries({ queryKey: key, exact: true }));
    },
  }), [source, owner, memberships, q, read, club, qc]);
  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>;
}

export function useDesk(): Ctx {
  const c = useContext(DeskContext);
  if (!c) throw new Error("useDesk outside DeskProvider");
  return c;
}

/** Query key for a desk read: scoped to account, source, club AND rank, so nothing crosses a switch or a role change. */
export function deskKey(ctx: Pick<Ctx, "account" | "source" | "club">, ...rest: unknown[]) {
  return ["desk", ctx.account, ctx.source.origin, "club", ctx.club?.club_id ?? null, ctx.club?.rank ?? null, ...rest];
}

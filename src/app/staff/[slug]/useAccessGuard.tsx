"use client";
/** Review of #441 at 84c9c0d6: what a private club page (customers, every-date search) shows in memory must never
 *  outlive the access it was obtained with, and an answer must never be shown out of order.
 *  - Every answer carries the account's tag and its rank AT THAT CLUB NOW. Another account (signed in meanwhile in the
 *    same browser) or no membership: everything shown is wiped and the page says so. A changed rank (promoted or
 *    demoted): everything shown is wiped and the page is rendered again for the new rank.
 *  - The same check runs without any click: on opening (also a back/forward restore from the router's cache), when
 *    the browser restores the page from its back/forward cache (pageshow), when the tab becomes visible or focused
 *    again, and every minute while visible. A check that cannot reach the server changes nothing (the next request
 *    is checked anyway).
 *  - Requests are numbered: an answer that arrives after a newer request was started, or after the page was wiped or
 *    cleared, is dropped (late, overlapping or out-of-order answers). */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { accessNow, type Access } from "./access";

export type Guarded = { ok: true; viewer: string; rank: number } | { ok: false; error: string };
export type GuardState = "" | "gone" | "switched";
const EVERY_MS = 60_000;

export type WipeReason = "gone" | "switched" | "role" | "restore";

export function useAccessGuard(slug: string, viewer: string, rank: number, wipe: (why: WipeReason) => void) {
  const router = useRouter();
  const [state, setState] = useState<GuardState>("");
  const [rankNow, setRankNow] = useState(rank);
  const [verified, setVerified] = useState(true);   // false from a back/forward-cache restore until a check passes
  const gen = useRef(0);                       // bumped by every new request, clear and wipe
  const rankRef = useRef(rank);
  const wipeRef = useRef(wipe); wipeRef.current = wipe;   // eslint-disable-line react-hooks/refs

  const invalidate = useCallback(() => { gen.current += 1; }, []);
  const next = useCallback(() => { gen.current += 1; return gen.current; }, []);
  const isLatest = useCallback((n: number) => n === gen.current, []);
  const current = useCallback(() => gen.current, []);     // for a request that must not supersede others (open a customer)

  /** Whether an answer may be shown. Wipes and says why when the account or its access changed. */
  const judge = useCallback((a: Guarded | undefined): boolean => {
    if (!a) return false;
    if (!a.ok) {
      if (a.error === "not_member") { gen.current += 1; wipeRef.current("gone"); setState("gone"); }
      return false;
    }
    if (a.viewer !== viewer) { gen.current += 1; wipeRef.current("switched"); setState("switched"); return false; }
    if (a.rank !== rankRef.current) {
      gen.current += 1; rankRef.current = a.rank; setRankNow(a.rank); wipeRef.current("role");
      router.refresh();                         // the server renders the page again for the new rank
      return false;
    }
    setVerified(true);
    return true;
  }, [viewer, router]);

  const check = useCallback(async () => {
    let a: Access | undefined;
    try { a = await accessNow(slug); } catch { return; }   // offline: nothing to conclude
    judge(a);
  }, [slug, judge]);

  useEffect(() => {
    const first = window.setTimeout(() => { void check(); }, 0);   // on opening, also after a back/forward navigation
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) { gen.current += 1; setVerified(false); wipeRef.current("restore"); void check(); } };
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    const onFocus = () => { void check(); };
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void check(); }, EVERY_MS);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(t); window.clearTimeout(first);
    };
  }, [check]);

  return { state, rankNow, verified, next, current, isLatest, invalidate, judge };
}

export function GuardNotice({ state, what }: { state: GuardState; what: string }) {
  if (!state) return null;
  const text = state === "switched"
    ? `This page was opened by another account. Reload the page to see ${what} for the account signed in now.`
    : `You no longer have access to this club's ${what}. Reload the page.`;
  return <div role="alert" className="rounded-2xl border border-danger/30 bg-cedar-soft p-4 text-sm text-danger">{text}</div>;
}

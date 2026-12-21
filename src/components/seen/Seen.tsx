"use client";
/**
 * Read rules on the website (0.8.0 plan §2.4): the Bell page and the game page mark a notice read only when the content
 * it is about has been on screen. The server renders mark nothing. `SeenProvider` owns one SeenTracker per page visit
 * (for the account the page was rendered for); each `SeenZone` reports its own visibility (IntersectionObserver).
 * The page is active only while `document.visibilityState === "visible"` and the window has focus.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ElementType, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";
import { isSeenItem, VISIBLE_RATIO, type ReadVia, type SeenItem } from "@/lib/seen/readRules";
import { SeenTracker, type SendResult } from "@/lib/seen/tracker";

type Ctx = { tracker: SeenTracker | null; byZone: Record<string, SeenItem[]> };
const SeenContext = createContext<Ctx>({ tracker: null, byZone: {} });

type Rpc = (fn: "mark_notices_read_v", args: { p_items: SeenItem[]; p_read_via: ReadVia }) => PromiseLike<{ data: unknown; error: unknown }>;
type Client = {
  rpc: Rpc;
  auth: {
    getUser: () => Promise<{ data: { user: { id: string } | null } }>;
    onAuthStateChange: (cb: (event: string, session: { user?: { id: string } } | null) => void) => { data: { subscription: { unsubscribe: () => void } } };
  };
};

/** One mark call: exact (id, rev) pairs, with the provenance; the server's `stale` list is returned (R1). */
export async function sendMarks(client: Pick<Client, "rpc">, items: SeenItem[], via: ReadVia): Promise<SendResult> {
  const { data, error } = await client.rpc("mark_notices_read_v", { p_items: items.map(({ id, rev }) => ({ id, rev })), p_read_via: via });
  if (error) return { ok: false };
  const stale = (data as { stale?: unknown } | null)?.stale;
  return { ok: true, stale: Array.isArray(stale) ? stale.filter((x): x is string => typeof x === "string") : [] };
}

export const pageActive = () => typeof document !== "undefined" && document.visibilityState === "visible" && document.hasFocus();

export function SeenProvider({ userId, readVia, byZone, children, client }: {
  userId: string;
  readVia: ReadVia;
  /** zone -> the unread notices (exact versions) whose content that zone shows */
  byZone: Record<string, SeenItem[]>;
  children: ReactNode;
  client?: Client;   // tests
}) {
  const [tracker, setTracker] = useState<SeenTracker | null>(null);
  useEffect(() => {
    const sb = client ?? (createClient() as unknown as Client);
    const t = new SeenTracker({
      userId,
      readVia,
      send: (items, via) => sendMarks(sb, items, via),
      currentUser: async () => (await sb.auth.getUser()).data.user?.id ?? null,
      onMarked: () => window.dispatchEvent(new Event(NOTICES_READ_EVENT)),   // the Bell's count follows
    });
    const sync = () => t.setActive(pageActive());
    const off = () => t.setActive(false);
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("blur", off);
    window.addEventListener("pagehide", off);
    // sign-out or another account in this browser: nothing more is marked on this page (R2)
    const { data: { subscription } } = sb.auth.onAuthStateChange((_e, session) => { if ((session?.user?.id ?? null) !== userId) t.stop(); });
    // The tracker is an external resource (timers, browser session) that must exist only in the browser and be created
    // afresh after every cleanup (React's development double mount stops the first one), so it is created here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTracker(t);
    return () => {
      t.stop();
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", off);
      window.removeEventListener("pagehide", off);
    };
  }, [userId, readVia, client]);
  const value = useMemo(() => ({ tracker, byZone }), [tracker, byZone]);
  return <SeenContext.Provider value={value}>{children}</SeenContext.Provider>;
}

/** Half of the zone on screen, or (for a zone taller than the window) half of the window filled by it. */
export function halfSeen(e: Pick<IntersectionObserverEntry, "intersectionRatio" | "intersectionRect" | "rootBounds" | "isIntersecting">): boolean {
  if (!e.isIntersecting) return false;
  if (e.intersectionRatio >= VISIBLE_RATIO) return true;
  const h = e.rootBounds?.height ?? (typeof window !== "undefined" ? window.innerHeight : 0);
  return h > 0 && e.intersectionRect.height >= VISIBLE_RATIO * h;
}

/**
 * Content that, once seen, reads the notices about it. `zones`: the zone names this content shows (the game page's
 * header shows the player's status and the court; when cancelled, the cancellation too). An item still unread when the
 * page was rendered gets the "New" mark for this visit.
 */
export function SeenZone({ zones, as, className, children, label = true, testId }: {
  zones: string[];
  as?: ElementType;
  className?: string;
  children: ReactNode;
  label?: boolean;
  testId?: string;
}) {
  const { tracker, byZone } = useContext(SeenContext);
  const ref = useRef<HTMLElement>(null);
  const key = zones.join("|");
  const items = useMemo(() => zones.flatMap((z) => (byZone[z] ?? []).filter(isSeenItem)), [byZone, key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [isNew] = useState(() => items.length > 0);   // for this visit: it stays after the mark
  useEffect(() => {
    if (!tracker) return;
    const names = key.split("|");
    for (const z of names) tracker.setZone(z, byZone[z] ?? []);
    const el = ref.current;
    let io: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver((entries) => {
        const e = entries[entries.length - 1];
        const v = halfSeen(e);
        for (const z of names) tracker.setVisible(z, v);
      }, { threshold: [0, 0.25, VISIBLE_RATIO, 0.75, 1] });
      io.observe(el);
    }
    return () => { io?.disconnect(); for (const z of names) tracker.removeZone(z); };
  }, [tracker, byZone, key]);
  const Tag = (as ?? "div") as ElementType;
  return (
    <Tag ref={ref} data-seen-zone={key} data-seen-new={isNew ? "true" : undefined} data-testid={testId}
      className={`${className ?? ""}${isNew ? " seen-new relative" : ""}`.trim()}>
      {isNew && label && <span className="pointer-events-none absolute -top-2 start-3 z-10 rounded-full bg-turf px-2 py-0.5 text-[12px] font-bold uppercase tracking-[0.04em] text-white">New</span>}
      {children}
    </Tag>
  );
}

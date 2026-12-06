import type React from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent, type ViewStyle, type StyleProp } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { markRead, useScreenVisible, type ReadVia } from "./activity";
import { SeenTracker, type ScreenNotice } from "./seenTracker";
import { readLog } from "./readLog";
import { useSession } from "./session";

/**
 * React side of the read rules (lib/seenTracker.ts): a screen creates one tracker for the signed-in account, gives it
 * its unread notices with the region that shows each one, and wraps that content in <SeenRegion>. Regions measure how
 * much of them is inside the screen's scroll viewport (on scroll, layout and focus) and report it; the tracker does
 * the rest. Activity reports its rows from the list's own viewability instead (setRegion directly).
 */
type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };
type Ctx = {
  register: (names: string[], node: Measurable) => () => void;
  check: () => void;
  newRegions: ReadonlySet<string>;
  /** the screen's scroll view: its ref (the viewport) and scroll handler */
  viewportRef: (n: unknown) => void;
  onScroll: () => void;
};
const SeenContext = createContext<Ctx | null>(null);

export function useSeenScreen({ notices, readVia, scope }: { notices: ScreenNotice[] | undefined; readVia: ReadVia; scope: "game" | "booking" | "activity" }) {
  const qc = useQueryClient();
  const session = useSession();
  const me = session.status === "signed-in" ? session.session.user.id : null;
  const meRef = useRef(me);
  meRef.current = me;
  const visible = useScreenVisible();
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const tracker = useMemo(() => (me ? new SeenTracker(me, {
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    account: () => meRef.current,
    onNew: (ids) => setNewIds(new Set(ids)),
    send: async (items) => {
      const ok = await markRead(qc, items, undefined, undefined, readVia);
      readLog.add({ ev: "mark-read", scope: scope === "activity" ? "activity" : scope, marked: ok ? items.length : 0, outcome: ok ? "ok" : "failed" });
      return ok ? "ok" : "failed";
    },
  }) : null), [me, qc, readVia, scope]);   // another account: a new tracker (the old one is disposed)
  useEffect(() => () => tracker?.dispose(), [tracker]);

  // regions and the viewport
  const viewport = useRef<Measurable | null>(null);
  const nodes = useRef(new Map<Measurable, string[]>());
  const check = useCallback(() => {
    const vp = viewport.current;
    if (!tracker || !vp) return;
    vp.measureInWindow((_vx, vy, _vw, vh) => {
      for (const [node, names] of nodes.current) {
        node.measureInWindow((_x, y, _w, h) => {
          const top = Math.max(y, vy), bottom = Math.min(y + h, vy + vh);
          const f = h > 0 ? Math.max(0, bottom - top) / h : 0;
          for (const n of names) tracker.setRegion(n, f);
        });
      }
    });
  }, [tracker]);
  const register = useCallback((names: string[], node: Measurable) => {
    nodes.current.set(node, names);
    check();
    return () => { nodes.current.delete(node); for (const n of names) tracker?.setRegion(n, 0); };
  }, [check, tracker]);

  useEffect(() => { tracker?.setNotices(notices ?? []); check(); }, [tracker, notices, check]);
  useEffect(() => { tracker?.setActive(visible.on); if (visible.on) check(); }, [tracker, visible.on, check]);

  const regionsOfNew = useMemo(() => {
    const s = new Set<string>();
    for (const n of notices ?? []) if (newIds.has(n.id) && n.region) s.add(n.region);
    return s;
  }, [notices, newIds]);
  const last = useRef(0);
  const onScroll = useCallback(() => {
    const now = Date.now();
    if (now - last.current < 100) return;   // throttled: at most ten measurements a second
    last.current = now;
    check();
  }, [check]);
  const viewportRef = useCallback((n: unknown) => { viewport.current = (n as Measurable | null) ?? null; if (n) check(); }, [check]);
  const ctx = useMemo<Ctx>(() => ({ register, check, newRegions: regionsOfNew, viewportRef, onScroll }), [register, check, regionsOfNew, viewportRef, onScroll]);
  return { tracker, ctx, newIds, onScroll, viewportRef, onMomentumEnd: check };
}

export function SeenProvider({ value, children }: { value: Ctx; children: ReactNode }) {
  return <SeenContext.Provider value={value}>{children}</SeenContext.Provider>;
}

/** Content that shows some notices. Outside a provider it is a plain View. */
export function SeenRegion({ names, style, children, testID }: { names: string[]; style?: StyleProp<ViewStyle>; children: ReactNode; testID?: string }) {
  const ctx = useContext(SeenContext);
  const node = useRef<React.ComponentRef<typeof View> | null>(null);
  const key = names.join(",");
  useEffect(() => {
    if (!ctx || !node.current) return;
    return ctx.register(key.split(","), node.current as unknown as Measurable);
  }, [ctx, key]);
  const onLayout = (_e: LayoutChangeEvent) => ctx?.check();
  return <View ref={node} collapsable={false} style={style} onLayout={onLayout} testID={testID}>{children}</View>;
}

/** Whether a region holds a notice that was unread when it first appeared on this visit ("New"). */
export function useIsNew(region: string): boolean {
  return useContext(SeenContext)?.newRegions.has(region) ?? false;
}
/** The screen's scroll view hooks: attach to the ScrollView that holds the regions (no-ops outside a provider). */
export function useSeenScroll(): { viewportRef?: (n: unknown) => void; onScroll?: () => void } {
  const ctx = useContext(SeenContext);
  return ctx ? { viewportRef: ctx.viewportRef, onScroll: ctx.onScroll } : {};
}

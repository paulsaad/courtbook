/**
 * Push diagnostics for EMULATOR TEST BUILDS ONLY (EXPO_PUBLIC_E2E=1, set by mobile-android-e2e.yml and the local e2e
 * runner; never by a release profile). Injects synthetic payloads into the app's OWN handlers — the same functions the
 * native listeners call (PushRoot.onForeground, onSync, taps.handleTap) — so a developer or a Maestro flow can test
 * banners, badge, tray clearing, account ownership and tap navigation without a real push provider.
 *
 *  - Nothing here sends anything: no provider, no server call, no booking, payment or read mutation. A tap only
 *    navigates, exactly as a real tap does.
 *  - The module is required only behind an inline `process.env.EXPO_PUBLIC_E2E === "1"` (a build-time constant); release bundles do not contain it
 *    (scripts/check-release-excludes.sh proves it on the real export).
 */
import { onForeground, onSync } from "./PushRoot";
import { handleTap, type TapResponse } from "./taps";
import { traySnapshot } from "./tray";
import type { PushTarget } from "./payload";

export type Inject =
  | { kind: "chat"; match: string; seq: number; owner: string; g?: number }
  | { kind: "game"; id: string; rev: number; noticeKind?: string; match: string; owner: string; g?: number }
  | { kind: "booking"; id: string; rev: number; booking: string; owner: string; g?: number }
  | { kind: "sync"; owner: string; g: number; badge: number; clear?: ({ n: string; r: number } | { c: string; s: number })[] }
  | { kind: "malformed"; raw: unknown };

/** The wire format the server sends (CONTRACT-080 §3): strings, as FCM/APNs data are. */
export function payloadOf(i: Inject): unknown {
  switch (i.kind) {
    case "chat": return { v: "1", t: "c", m: i.match, s: String(i.seq), p: i.owner, g: String(i.g ?? 1) };
    case "game": return { v: "1", t: "n", id: i.id, r: String(i.rev), k: i.noticeKind ?? "join_request", b: null, m: i.match, p: i.owner, g: String(i.g ?? 1) };
    case "booking": return { v: "1", t: "n", id: i.id, r: String(i.rev), k: "booking_confirmed", b: i.booking, m: null, p: i.owner, g: String(i.g ?? 1) };
    case "sync": return { v: "1", t: "r", p: i.owner, g: String(i.g), badge: String(i.badge), clear: JSON.stringify(i.clear ?? []) };
    case "malformed": return i.raw;
  }
}

export type DiagLog = { at: number; what: string; result: unknown }[];
const log: DiagLog = [];
const record = (what: string, result: unknown) => { log.push({ at: Date.now(), what, result }); if (log.length > 50) log.shift(); return result; };
export const diagnosticsLog = (): DiagLog => log.slice();

/** As if the push arrived with the app in front: returns whether a banner would show; a sync updates badge/tray. */
export async function injectReceived(i: Inject, me: string | null, refresh: () => void = () => {}): Promise<{ shown: boolean }> {
  const data = payloadOf(i);
  const shown = onForeground(data, me, refresh);
  await onSync(data, me);
  return record(`received ${i.kind}`, { shown }) as { shown: boolean };
}

let seq = 0;
/** As if the person tapped it. `repeatOf` replays an earlier response (same identifier and date): a duplicate. */
export function injectTap(i: Inject, me: string | null, navigate: (t: PushTarget) => void, repeatOf?: TapResponse): { response: TapResponse; target: PushTarget | null } {
  const response: TapResponse = repeatOf ?? { notification: { request: { identifier: `diag-${++seq}`, content: { data: payloadOf(i) } }, date: Date.now() } };
  const target = handleTap(response, me, navigate, () => {});
  record(`tap ${i.kind}${repeatOf ? " (repeat)" : ""}`, target);
  return { response, target };
}

export function diagnosticsState() {
  return { tray: traySnapshot(), log: log.slice(-10).map((e) => ({ what: e.what, result: e.result })) };
}

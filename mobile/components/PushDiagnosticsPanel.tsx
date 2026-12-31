/**
 * Profile → Test tools → Push diagnostics (EMULATOR TEST BUILDS ONLY; required only when PUSH_DIAGNOSTICS). Buttons
 * inject synthetic payloads into the app's real push handlers (lib/push/diagnostics.ts) for the signed-in account or a
 * fixed foreign account; the state line shows the tray's generation record and the last results, for Maestro to read.
 * Synthetic IDs only. No network, no mutation: a tap navigates as a real tap does.
 */
import { useState } from "react";
import { View } from "react-native";
import { PlainText as Text } from "./Text";
import { router } from "expo-router";
import { Button } from "./Button";
import { diagnosticsState, injectReceived, injectTap, type Inject } from "../lib/push/diagnostics";
import type { TapResponse } from "../lib/push/taps";

const FOREIGN = "00000000-0000-4000-8000-0000000000f0";

export function PushDiagnosticsPanel({ me, match, booking }: { me: string | null; match?: string; booking?: string }) {
  const [state, setState] = useState(() => JSON.stringify(diagnosticsState()));
  const [last, setLast] = useState<TapResponse | null>(null);
  const owner = me ?? FOREIGN;
  const refresh = () => setState(JSON.stringify(diagnosticsState()));
  const recv = async (i: Inject) => { await injectReceived(i, me); refresh(); };
  const tap = (i: Inject) => { const r = injectTap(i, me, (t) => router.push(t as never)); setLast(r.response); refresh(); };
  const m = match ?? "00000000-0000-4000-8000-0000000000a1";
  const b = booking ?? "00000000-0000-4000-8000-0000000000b1";
  const B = (id: string, label: string, run: () => void) => <Button key={id} testID={`push-diag-${id}`} label={label} variant="secondary" onPress={run} />;
  return (
    <View testID="push-diag-panel">
      <Text>Push diagnostics (synthetic, nothing is sent)</Text>
      {B("chat", "Chat message arrives", () => void recv({ kind: "chat", match: m, seq: 1, owner }))}
      {B("game", "Join request arrives", () => void recv({ kind: "game", id: "diag-n1", rev: 1, match: m, owner }))}
      {B("sync-new", "Badge sync g=5 badge=3", () => void recv({ kind: "sync", owner, g: 5, badge: 3 }))}
      {B("sync-old", "Badge sync g=4 badge=9 (older)", () => void recv({ kind: "sync", owner, g: 4, badge: 9 }))}
      {B("foreign", "Foreign account's sync", () => void recv({ kind: "sync", owner: FOREIGN === owner ? "00000000-0000-4000-8000-0000000000f1" : FOREIGN, g: 99, badge: 42 }))}
      {B("malformed", "Malformed payload", () => void recv({ kind: "malformed", raw: { v: "1", t: "n", p: owner } }))}
      {B("tap-chat", "Tap: chat", () => tap({ kind: "chat", match: m, seq: 1, owner }))}
      {B("tap-game", "Tap: game", () => tap({ kind: "game", id: "diag-n2", rev: 1, noticeKind: "game_changed", match: m, owner }))}
      {B("tap-booking", "Tap: booking", () => tap({ kind: "booking", id: "diag-n3", rev: 1, booking: b, owner }))}
      {B("tap-repeat", "Repeat the last tap", () => { if (last) { injectTap({ kind: "malformed", raw: null }, me, (t) => router.push(t as never), last); refresh(); } })}
      <Text testID="push-diag-state" selectable>{state}</Text>
    </View>
  );
}

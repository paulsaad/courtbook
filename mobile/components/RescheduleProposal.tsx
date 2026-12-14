import { useState } from "react";
import { Alert, Platform, View, StyleSheet } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { supabase } from "../lib/supabase";
import { useMyId } from "../lib/bookings";
import { myKeys } from "../lib/myBookings";
import { accept, decline, decisionText, fetchProposals, proposalFor, proposalsKey, FAILURE_TEXT, type Decision, type Rpc } from "../lib/reschedule";
import { Text } from "./Text";
import { Button } from "./Button";
import { color, radius, space } from "../lib/theme";

const rpc: Rpc = (fn, a) => supabase.rpc(fn, a ?? {});
const ask = (title: string, body: string, ok: string, run: () => void) => {
  if (Platform.OS === "web") { if (globalThis.confirm?.(`${title}\n\n${body}`) ?? true) run(); return; }
  Alert.alert(title, body, [{ text: "Not now", style: "cancel" }, { text: ok, onPress: run }]);
};

/**
 * Draft 0149, the player's side, on the booking screen: the club proposes another time. Original and proposed are shown
 * side by side; the booking screen keeps showing the ORIGINAL time until the server answers accepted. Hidden on a
 * server without 0149, for walk-ins (no player), and when there is nothing open or recently decided for this booking.
 */
export function RescheduleProposal({ bookingId, tz }: { bookingId: string; tz: string }) {
  const me = useMyId();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: proposalsKey(me ?? ""), enabled: !!me, queryFn: () => fetchProposals(rpc, me!), refetchInterval: 60_000 });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Decision | null>(null);
  // an answer read for another account is never shown (account switch while the read was in flight)
  if (!me || q.data?.kind !== "ok" || q.data.owner !== me) return null;
  const p = proposalFor(q.data.rows, bookingId);
  if (!p) return null;
  const t = (iso: string) => formatInTimeZone(new Date(iso), tz, "EEE d MMM · HH:mm");
  const hm = (iso: string) => formatInTimeZone(new Date(iso), tz, "HH:mm");
  const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;
  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: proposalsKey(me) }), qc.invalidateQueries({ queryKey: myKeys.booking(bookingId, me) }), qc.invalidateQueries({ queryKey: ["my-agenda"] })]);
  };
  const run = async (f: () => Promise<Decision>) => { setBusy(true); const d = await f(); setResult(d); await refresh(); setBusy(false); };
  const open = p.status === "open" && Date.parse(p.expires_at) > Date.now();
  return (
    <View style={st.box} testID="reschedule-proposal" accessibilityRole="summary">
      <Text variant="strong">{open ? `${p.club_name} proposes another time` : "The club's proposal"}</Text>
      <View style={st.row}>
        <View style={st.col} accessible accessibilityLabel={`Your booking now: ${t(p.from_start)} to ${hm(p.from_end)}, ${p.from_court}`}>
          <Text variant="caption">Your booking now</Text>
          <Text variant="body">{t(p.from_start)}–{hm(p.from_end)}</Text>
          <Text variant="secondary">{p.from_court}</Text>
          <Text variant="secondary">{money(p.current_price)}</Text>
        </View>
        <View style={st.col} accessible accessibilityLabel={`Proposed: ${t(p.to_start)} to ${hm(p.to_end)}, ${p.to_court}, ${money(p.price)}`}>
          <Text variant="caption">Proposed</Text>
          <Text variant="body">{t(p.to_start)}–{hm(p.to_end)}</Text>
          <Text variant="secondary">{p.to_court}</Text>
          <Text variant="secondary">{money(p.price)}{p.price !== p.current_price ? " (price changes)" : ""}</Text>
        </View>
      </View>
      {open ? (
        <>
          <Text variant="caption">Your booking stays as it is until you accept. The proposed time isn't held for you: if someone books it first, nothing changes. Open until {t(p.expires_at)}.</Text>
          <Button label="Accept the new time" busy={busy} onPress={() => ask("Move your booking?", `To ${t(p.to_start)}–${hm(p.to_end)}, ${p.to_court}, ${money(p.price)}.`, "Accept", () => void run(() => accept(rpc, p.proposal_id)))} />
          <Button variant="secondary" label="Keep my booking" busy={busy} onPress={() => ask("Decline the proposal?", "Your booking stays as it is.", "Decline", () => void run(() => decline(rpc, p.proposal_id)))} />
        </>
      ) : (
        <Text variant="body">{p.status === "accepted" ? "Accepted: your booking was moved." : p.status === "declined" ? "You declined it. Your booking stayed as it was."
          : p.status === "withdrawn" ? "The club withdrew it. Your booking stays as it was." : p.status === "failed" ? (FAILURE_TEXT[p.failure ?? ""] ?? "It couldn't be made. Your booking stayed as it was.")
          : "It expired. Your booking stays as it was."}</Text>
      )}
      {result ? <Text variant="strong" accessibilityRole="alert">{decisionText(result)}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  box: { borderWidth: 2, borderColor: color.cedarDeep, borderRadius: radius.md, padding: space.md, gap: space.sm, backgroundColor: color.card },
  row: { flexDirection: "row", gap: space.md, flexWrap: "wrap" },
  col: { flex: 1, minWidth: 140, gap: 2 },
});

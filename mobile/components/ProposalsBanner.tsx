import { Pressable, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { supabase } from "../lib/supabase";
import { useMyId } from "../lib/bookings";
import { fetchProposals, proposalsKey, type Rpc } from "../lib/reschedule";
import { Text } from "./Text";
import { color, radius, space } from "../lib/theme";

const rpc: Rpc = (fn, a) => supabase.rpc(fn, a ?? {});
/** Draft 0149: the in-app sign of an open proposal (push is off). One line per open proposal, opening its booking. */
export function ProposalsBanner() {
  const me = useMyId();
  const router = useRouter();
  const q = useQuery({ queryKey: proposalsKey(me ?? ""), enabled: !!me, queryFn: () => fetchProposals(rpc, me!), refetchInterval: 60_000 });
  if (!me || q.data?.kind !== "ok" || q.data.owner !== me) return null;
  const open = q.data.rows.filter((r) => r.status === "open" && Date.parse(r.expires_at) > Date.now());
  return (
    <>
      {open.map((p) => (
        <Pressable key={p.proposal_id} accessibilityRole="button" accessibilityLabel={`${p.club_name} proposes a new time for your booking. Open it`}
          onPress={() => router.push(`/booking/${p.booking_id}`)} style={st.box} testID="proposal-banner">
          <Text variant="strong">New time proposed by {p.club_name}</Text>
          <Text variant="secondary">Your booking {formatInTimeZone(new Date(p.from_start), "Asia/Beirut", "EEE d MMM HH:mm")} stays until you accept. Tap to see it.</Text>
        </Pressable>
      ))}
    </>
  );
}
const st = StyleSheet.create({ box: { borderWidth: 2, borderColor: color.cedarDeep, borderRadius: radius.md, padding: space.md, gap: 2, backgroundColor: color.cedarSoft } });

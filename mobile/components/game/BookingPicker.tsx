import { tr } from "../../lib/i18n";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useWindowInsets } from "../../lib/insets";
import { formatInTimeZone } from "date-fns-tz";
import { hhmm } from "@shared/time";
import { Text } from "../Text";
import { Icon } from "../Icon";
import { useAgenda } from "../../lib/bookings";

import { color, font, radius, space, TOUCH } from "../../lib/theme";
import { useSportName } from "../../lib/sportNames";

/**
 * GR-9 "Link another existing booking": the organiser's own upcoming confirmed bookings (my_agenda,
 * the M2 list). Picking one only links it — resolve_court checks it is theirs, confirmed, in the
 * future, the same sport and not linked to another game, and refuses otherwise. Nothing is booked.
 * Shown only when game writes are switched on.
 */
export function BookingPicker({ visible, sport, onPick, onClose }: { visible: boolean; sport: string; onPick: (bookingId: string) => void; onClose: () => void }) {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const insets = useWindowInsets();   // a Modal: its own window, over the bars
  const agenda = useAgenda(visible);
  const now = Date.now();
  const rows = (agenda.data ?? []).filter((r) => r.kind === "booking" && r.status === "confirmed" && new Date(r.start_at).getTime() > now);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr("Close")} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]}>
        <View style={styles.head}>
          <Text variant="heading" accessibilityRole="header">Link a booking</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Close")} onPress={onClose} style={styles.close}><Icon name="close" size={22} /></Pressable>
        </View>
        <Text variant="secondary" style={styles.intro}>{`Your upcoming ${sportLabel(sport).toLowerCase()} bookings. The game moves to the booking's time and court.`}</Text>
        <ScrollView>
          {rows.map((r) => (
            <Pressable key={r.id} testID={`pick-${r.id}`} accessibilityRole="button" onPress={() => onPick(r.id)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.panel }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="strong">{`${formatInTimeZone(new Date(r.start_at), r.timezone, "EEE d MMM")} · ${hhmm(r.start_at, r.timezone)}${r.end_at ? `–${hhmm(r.end_at, r.timezone)}` : ""}`}</Text>
                <Text variant="secondary">{[r.club_name, r.title].filter(Boolean).join(" · ")}</Text>
              </View>
              <Icon name="chevronRight" size={20} color={color.muted} />
            </Pressable>
          ))}
          {agenda.isSuccess && rows.length === 0 ? <Text variant="secondary" style={styles.intro}>You have no upcoming confirmed bookings.</Text> : null}
          {agenda.isPending && agenda.fetchStatus === "paused" ? <Text variant="secondary" style={styles.intro} testID="picker-offline">You're offline. Connect to the internet to see your bookings.</Text>
            : agenda.isPending ? <Text variant="secondary" style={styles.intro}>Loading your bookings…</Text> : null}
          {/* a failed read is not "no bookings": say so and offer a retry (it used to show nothing at all) */}
          {agenda.isError && !agenda.data ? (
            <View style={styles.intro} testID="picker-error">
              <Text variant="secondary">Couldn't load your bookings.</Text>
              <Pressable accessibilityRole="button" onPress={() => void agenda.refetch()} style={{ minHeight: TOUCH, justifyContent: "center" }}>
                <Text style={{ fontFamily: font.semibold, color: color.cedarDeep }}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(15,21,18,0.35)" },
  sheet: { maxHeight: "75%", backgroundColor: color.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.xl, paddingTop: space.lg },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginRight: -space.md },
  intro: { paddingHorizontal: space.xl, paddingVertical: space.sm },
  row: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.xl, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: color.rule },
  label: { fontFamily: font.semibold },
});

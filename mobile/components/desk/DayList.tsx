import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { Text } from "../Text";
import { bookingState, stateText } from "../../lib/desk/states";
import { timeIn } from "../../lib/desk/format";
import type { DeskBooking, DeskCourt, DeskMark } from "../../lib/desk/types";
import { color, radius, space } from "../../lib/theme";

/**
 * WS4 (pilot campaign): the day as one chronological list (every court), for reception between check-ins. Each line
 * says its state in words (no colour alone) and two server facts when they apply: kept outside the current opening
 * hours (club_bookings_outside_hours_list) and an open reschedule proposal (desk_reschedule_proposals). A line is what
 * the last read said: the database decides every booking when it is made.
 */
export function DayList({ bookings, courts, marks, tz, outside, proposals, refreshing, onRefresh, onOpen, readAt }: {
  bookings: DeskBooking[]; courts: DeskCourt[]; marks: Map<string, DeskMark>; tz: string; outside: Set<string> | null; proposals: Set<string> | null;
  refreshing: boolean; onRefresh: () => void; onOpen: (b: DeskBooking) => void; readAt: number | null;
}) {
  const now = Date.now();
  const rows = [...bookings].sort((a, b) => a.start_at.localeCompare(b.start_at) || (courts.findIndex((k) => k.id === a.court_id) - courts.findIndex((k) => k.id === b.court_id)));
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />} testID="desk-day-list">
      {readAt ? <Text variant="caption">{`As read at ${new Date(readAt).toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}. Free times are checked again when you book.`}</Text> : null}
      {rows.length === 0 ? <Text variant="secondary">No bookings this day.</Text> : rows.map((b) => {
        const st = bookingState(b, marks.get(b.id), now);
        const court = courts.find((k) => k.id === b.court_id)?.name ?? "Court";
        const who = b.guest_name ?? (b.player_id ? "App player" : "Booking");
        const flags = [outside?.has(b.id) ? "outside current hours" : null, proposals?.has(b.id) ? "new time proposed" : null].filter(Boolean) as string[];
        return (
          <Pressable key={b.id} onPress={() => onOpen(b)} accessibilityRole="button"
            accessibilityLabel={`${timeIn(b.start_at, tz)} to ${timeIn(b.end_at, tz)}, ${court}, ${who}, ${stateText(st)}${flags.length ? `, ${flags.join(", ")}` : ""}. Open the booking.`}
            style={{ backgroundColor: color.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.md, gap: 2, opacity: st === "cancelled" ? 0.7 : 1 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
              <Text variant="strong">{`${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)}`}</Text>
              <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>{stateText(st)}</Text>
            </View>
            <Text variant="body" numberOfLines={2}>{`${court} · ${who}${b.source === "staff" || b.source === "desk" ? " · walk-in" : ""}`}</Text>
            {flags.length ? <Text variant="caption" style={{ color: color.warnInk }}>{`⚑ ${flags.join(" · ")}`}</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

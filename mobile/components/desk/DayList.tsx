import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { Button } from "../Button";
import { Text } from "../Text";
import { timeIn } from "../../lib/desk/format";
import { dayLines, type Line, type Section } from "../../lib/desk/dayList";
import type { DeskBooking, DeskCourt, DeskMark, MoneyRow } from "../../lib/desk/types";
import { color, radius, space } from "../../lib/theme";

/**
 * The day as a list for reception (pilot review item 5): In progress, Next, then Ended and Cancelled folded by default.
 * Each card: time and court; the customer as the server names them for staff; arrival state and payment state in
 * words (never colour alone). Two server flags when they apply: kept outside the current opening hours, and a new time
 * proposed. A card is what the last read said; the database decides every booking when it is made.
 */
export function DayList({ bookings, courts, marks, money, moneyState, tz, outside, proposals, refreshing, onRefresh, onOpen, readAt, isToday }: {
  bookings: DeskBooking[]; courts: DeskCourt[]; marks: Map<string, DeskMark>; money: Map<string, MoneyRow> | null; moneyState: "ok" | "unread" | "hidden";
  tz: string; outside: Set<string> | null; proposals: Set<string> | null; refreshing: boolean; onRefresh: () => void; onOpen: (b: DeskBooking) => void; readAt: number | null; isToday: boolean;
}) {
  const now = Date.now();
  const [open, setOpen] = useState<{ ended: boolean; cancelled: boolean }>({ ended: false, cancelled: false });
  const order = (id: string) => courts.findIndex((k) => k.id === id);
  const g = dayLines(bookings, marks, money, now, order, moneyState);
  const live = g.now.length + g.next.length;
  // ended bookings fold only when something is still to come (a past day shows them all)
  const endedOpen = open.ended || live === 0;
  const card = (l: Line) => {
    const court = courts.find((k) => k.id === l.b.court_id)?.name ?? "Court";
    const flags = [outside?.has(l.b.id) ? "outside current hours" : null, proposals?.has(l.b.id) ? "new time proposed" : null].filter(Boolean) as string[];
    const status = [l.arrival, l.pay].filter(Boolean).join(" · ");
    return (
      <Pressable key={l.b.id} onPress={() => onOpen(l.b)} accessibilityRole="button" testID={`day-line-${l.b.id}`}
        accessibilityLabel={`${timeIn(l.b.start_at, tz)} to ${timeIn(l.b.end_at, tz)}, ${court}, ${l.who}${l.app ? ", booked in the app" : ""}, ${status}${flags.length ? `, ${flags.join(", ")}` : ""}. Open the booking.`}
        style={{ backgroundColor: color.card, borderRadius: radius.md, borderWidth: 1, borderColor: l.arrivalUrgent ? color.warnInk : color.line, paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2, opacity: l.section === "cancelled" ? 0.7 : 1 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm, flexWrap: "wrap" }}>
          <Text variant="strong">{`${timeIn(l.b.start_at, tz)}–${timeIn(l.b.end_at, tz)}`}</Text>
          <Text variant="secondary" style={{ flexShrink: 1, textAlign: "right" }}>{court}</Text>
        </View>
        <Text variant="body">{`${l.who}${l.app ? " · app" : ""}`}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.sm }}>
          <Text variant="label" style={l.arrivalUrgent ? { color: color.warnInk } : undefined}>{l.arrival}</Text>
          {l.pay ? <Text variant="label" style={{ color: color.ink }}>{`· ${l.pay}`}</Text> : null}
        </View>
        {flags.length ? <Text variant="caption" style={{ color: color.warnInk }}>{`⚑ ${flags.join(" · ")}`}</Text> : null}
      </Pressable>
    );
  };
  const head = (t: string) => <Text variant="label" accessibilityRole="header" style={{ marginTop: space.sm }}>{t}</Text>;
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />} testID="desk-day-list">
      {readAt ? <Text variant="caption">{`As read at ${timeIn(new Date(readAt).toISOString(), tz)} (club time). Free times are checked again when you book.${moneyState === "unread" ? " Payments couldn't be read." : ""}`}</Text> : null}
      {bookings.length === 0 ? <Text variant="secondary">No bookings this day.</Text> : null}
      {g.now.length ? <>{head(isToday ? `In progress · now ${timeIn(new Date(now).toISOString(), tz)}` : "In progress")}{g.now.map(card)}</> : null}
      {g.next.length ? <>{head(`Next (${g.next.length})`)}{g.next.map(card)}</> : null}
      {g.ended.length ? (
        <>
          {live > 0 ? <Button variant="quiet" label={`${endedOpen ? "Hide" : "Show"} ${g.ended.length} ended booking${g.ended.length > 1 ? "s" : ""}`} onPress={() => setOpen({ ...open, ended: !open.ended })} testID="day-list-ended" />
            : head(`Ended (${g.ended.length})`)}
          {endedOpen ? g.ended.map(card) : null}
        </>
      ) : null}
      {g.cancelled.length ? (
        <>
          <Button variant="quiet" label={`${open.cancelled ? "Hide" : "Show"} ${g.cancelled.length} cancelled`} onPress={() => setOpen({ ...open, cancelled: !open.cancelled })} testID="day-list-cancelled" />
          {open.cancelled ? g.cancelled.map(card) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

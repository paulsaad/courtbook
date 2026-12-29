import { caps } from "../lib/i18n";
import { StyleSheet, View } from "react-native";
import type { ReactNode } from "react";
import { Text } from "./Text";
import { SportMark } from "./SportMark";
import { color, font, radius, elevation } from "../lib/theme";

/**
 * A booking, drawn as the Direction A+ ticket (revision 2, approved by Paul 13 Dec; shared spec §5): an emerald stub
 * with the weekday, the day number and the month, two notches where the stub meets the body, and a white body with the
 * time (600), the court and club, the club's logo and the status pills. The booking's details (payment, cancellation)
 * follow under a hairline as rows, passed in by the screen, so their wording always comes from the booking itself,
 * never from this component.
 *
 * Kept from the device tests: the time is one text (no wrapping, baseline-aligned row of separate times, the iPhone
 * overlap of 14 Nov), it may wrap at the dash at large text instead of being cut, and screen readers get the full date
 * and times in one label.
 */
export const TICKET_TIME_MAX_SCALE = 1.4;
export type TicketStub = { weekday: string; day: string; month: string };

/** "Saturday 19 December" → SAT / 19 / DEC, for callers that only have the long date. */
export function stubFromDate(date: string): TicketStub {
  const parts = date.trim().split(/\s+/);
  const day = parts.find((p) => /^\d{1,2}$/.test(p)) ?? "";
  const i = parts.indexOf(day);
  return { weekday: caps((parts[0] ?? "").slice(0, 3)), day, month: caps((parts[i + 1] ?? "").slice(0, 3)) };
}

export function Ticket({ date, start, end, sport, place, logo, pills, stub, children }: {
  date: string; start: string; end?: string;
  sport?: { key: string; label: string };
  /** "Padel 1 · Cedars Sports Club" */
  place?: string;
  logo?: ReactNode;
  pills?: ReactNode;
  stub?: TicketStub;
  children?: ReactNode;
}) {
  const s = stub ?? stubFromDate(date);
  return (
    <View style={styles.card} accessibilityLabel={`${date}, ${start}${end ? ` to ${end}` : ""}`} testID="ticket">
      <View style={styles.head}>
        <View style={styles.stub} testID="ticket-stub" accessible={false} importantForAccessibility="no-hide-descendants">
          <Text style={styles.stubDay} maxFontSizeMultiplier={1.2}>{s.weekday}</Text>
          <Text style={styles.stubNum} maxFontSizeMultiplier={1.2}>{s.day}</Text>
          <Text style={styles.stubDay} maxFontSizeMultiplier={1.2}>{s.month}</Text>
        </View>
        <View style={styles.main} testID="ticket-times">
          <View style={styles.topRow}>
            <Text style={styles.time} testID="ticket-time" maxFontSizeMultiplier={TICKET_TIME_MAX_SCALE} numberOfLines={2}>
              {end ? `${start}–${end}` : start}
            </Text>
            {logo ? <View style={styles.logo} testID="ticket-logo">{logo}</View> : null}
          </View>
          {place ? <Text variant="secondary" numberOfLines={2}>{place}</Text> : null}
          {sport || pills ? (
            <View style={styles.pills}>
              {sport ? (
                <View style={styles.pill} testID="ticket-sport">
                  <SportMark sport={sport.key} size={14} color={color.cedarDeep} />
                  <Text style={styles.pillText}>{sport.label}</Text>
                </View>
              ) : null}
              {pills}
            </View>
          ) : null}
        </View>
        {/* the two notches where the stub meets the body: page-coloured half circles, decorative */}
        <View style={[styles.notch, styles.notchTop]} accessible={false} testID="ticket-notch" />
        {children ? null : <View style={[styles.notch, styles.notchBottom]} accessible={false} />}
      </View>
      {children ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

/** A status or detail pill on the ticket (icon + words; never colour alone). */
export function TicketPill({ label, tone = "neutral", icon }: { label: string; tone?: "ok" | "neutral" | "danger"; icon?: ReactNode }) {
  const t = tone === "ok" ? [color.okSoft, color.ok] : tone === "danger" ? [color.dangerSoft, color.danger] : [color.surface2, color.muted];
  return (
    <View style={[styles.pill, { backgroundColor: t[0], borderColor: tone === "neutral" ? color.line : t[0] }]} testID="ticket-pill">
      {icon}
      <Text style={[styles.pillText, { color: t[1] }]}>{label}</Text>
    </View>
  );
}

export function TicketRow({ label, value, note, last = false, tone }: { label: string; value: string; note?: string; last?: boolean; tone?: "danger" }) {
  return (
    <View style={[styles.row, !last && styles.rowRule]}>
      <Text variant="secondary">{label}</Text>
      <View style={styles.rowValue}>
        {tone === "danger"
          // the approved status style: cancelled in the error colour, in words, on its soft fill (as in Bookings)
          ? <View style={styles.badge} testID="status-badge"><Text style={styles.badgeText} noTranslate>{caps(value)}</Text></View>
          : <Text variant="strong" style={{ textAlign: "right" }}>{value}</Text>}
        {note ? <Text variant="caption" style={{ textAlign: "right" }}>{note}</Text> : null}
      </View>
    </View>
  );
}

const STUB = 84, NOTCH = 14;
const styles = StyleSheet.create({
  card: { borderRadius: radius.card, backgroundColor: color.card, borderWidth: 1, borderColor: color.line, overflow: "hidden", ...elevation.floating },
  head: { flexDirection: "row", alignItems: "stretch" },
  stub: { width: STUB, backgroundColor: color.cedar, alignItems: "center", justifyContent: "center", paddingVertical: 16, gap: 2 },
  stubDay: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 1, color: color.onDarkMuted },
  stubNum: { fontFamily: font.semibold, fontSize: 30, lineHeight: 34, color: color.onDark },
  main: { flex: 1, minWidth: 0, paddingHorizontal: 16, paddingVertical: 14, gap: 4 },
  topRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  time: { flex: 1, minWidth: 0, fontFamily: font.semibold, fontSize: 20, lineHeight: 26, color: color.ink, fontVariant: ["tabular-nums"] },
  logo: { flexShrink: 0 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  pill: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 26, paddingVertical: 3, paddingHorizontal: 8, borderRadius: radius.statusPill, borderWidth: 1, borderColor: color.cedarSoft, backgroundColor: color.cedarSoft },
  pillText: { fontFamily: font.medium, fontSize: 12, color: color.emInk },
  notch: { position: "absolute", left: STUB - NOTCH / 2, width: NOTCH, height: NOTCH, borderRadius: NOTCH / 2, backgroundColor: color.ground },
  notchTop: { top: -NOTCH / 2 },
  notchBottom: { bottom: -NOTCH / 2 },
  body: { paddingHorizontal: 16, paddingVertical: 2, borderTopWidth: 1, borderTopColor: color.line },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowRule: { borderBottomWidth: 1, borderBottomColor: color.rule },
  rowValue: { flexShrink: 1, alignItems: "flex-end" },
  badge: { backgroundColor: color.dangerSoft, borderRadius: radius.statusPill, paddingHorizontal: 8, paddingVertical: 4 },
  badgeText: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 0.6, color: color.danger },
});

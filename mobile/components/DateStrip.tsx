import { tr } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { color, font, radius, space, TOUCH } from "../lib/theme";
import { haptic } from "../lib/haptics";
import { useWindowInsets } from "../lib/insets";

/**
 * The booking window as a strip of days (Direction A+, shared spec §5): the chosen day is an emerald rounded square;
 * today carries a small red dot (brand graphic) under its number. With `more`, a "More dates" tile after the strip opens every day of the window at once, so the
 * whole window is one tap away: the tile comes first, before the days (ChatGPT review, 4 Dec).
 */
export type Day = { key: string; weekday: string; day: string; a11y: string };

export function DateStrip({ days, selected, onSelect, disabled = false, more = false, windowNote }: {
  days: Day[]; selected: string; onSelect: (key: string) => void; disabled?: boolean; more?: boolean; windowNote?: string;
}) {
  const [open, setOpen] = useState(false);
  const pick = (k: string) => { haptic.select(); onSelect(k); };
  // the selected day is always brought into view (a strip that starts in the past, or a day chosen in the sheet)
  const strip = useRef<ScrollViewInstance>(null);
  const xs = useRef(new Map<string, number>());
  const [laidOut, setLaidOut] = useState(0);
  useEffect(() => { const x = xs.current.get(selected); if (x !== undefined) strip.current?.scrollTo({ x: Math.max(0, x - 72), animated: false }); }, [selected, laidOut]);
  return (
    <>
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityRole="tablist">
        {more && (
          <Pressable accessibilityRole="button" accessibilityLabel={tr(`More dates${windowNote ? `. ${windowNote}` : ""}`)} testID="more-dates"
                     disabled={disabled} onPress={() => setOpen(true)} style={[styles.day, styles.more, disabled && { opacity: 0.5 }]}>
            <Icon name="calendar" size={20} color={color.cedar} />
            <Text numberOfLines={1} style={styles.moreText}>More</Text>
          </Pressable>
        )}
        {days.map((d) => {
          const on = d.key === selected;
          return (
            <Pressable
              key={d.key}
              accessibilityRole="tab"
              accessibilityLabel={tr(d.a11y)}
              testID={`day-${d.key}`}
              accessibilityState={{ selected: on, disabled }}
              disabled={disabled}
              onPress={() => pick(d.key)}
              onLayout={(e) => { xs.current.set(d.key, e.nativeEvent.layout.x); if (d.key === selected) setLaidOut((n) => n + 1); }}
              style={[styles.day, on ? styles.dayOn : styles.dayOff, disabled && !on && { opacity: 0.5 }]}
            >
              <Text numberOfLines={1} style={[styles.weekday, on && styles.onText]}>{d.weekday}</Text>
              <Text style={[styles.num, on && styles.onText]}>{d.day}</Text>
              <View style={[styles.mark, d.weekday === "Today" && styles.markToday]} testID={d.weekday === "Today" ? "today-dot" : undefined} />
            </Pressable>
          );
        })}
      </ScrollView>
      {more && open && <DateSheet open={open} days={days} selected={selected} note={windowNote} onClose={() => setOpen(false)} onSelect={(k) => { pick(k); setOpen(false); }} />}
    </>
  );
}

/** Every day of the booking window in one sheet, seven to a row. */
function DateSheet({ open, days, selected, note, onClose, onSelect }: { open: boolean; days: Day[]; selected: string; note?: string; onClose: () => void; onSelect: (k: string) => void }) {
  const insets = useWindowInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr("Close")} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} testID="date-sheet">
        <View style={styles.head}>
          <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>Choose a date</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Close")} onPress={onClose} style={styles.close}><Icon name="close" size={22} /></Pressable>
        </View>
        {note ? <Text variant="secondary">{note}</Text> : null}
        {/* Scrolls at any text size; each month is named, so a window that crosses into the next month reads clearly. */}
        <ScrollView style={{ maxHeight: height * 0.6 }} contentContainerStyle={{ gap: space.md }} testID="date-sheet-scroll">
          {byMonth(days).map((m) => (
            <View key={m.title} style={{ gap: space.sm }}>
              <Text variant="eyebrow" accessibilityRole="header" testID={`month-${m.title}`}>{m.title}</Text>
              <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={m.title}>
                {m.days.map((d) => {
                  const on = d.key === selected;
                  return (
                    <Pressable key={d.key} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={tr(d.a11y)} testID={`sheet-day-${d.key}`}
                               onPress={() => onSelect(d.key)} style={[styles.cell, on ? styles.dayOn : styles.dayOff]}>
                      <Text numberOfLines={1} style={[styles.weekday, on && styles.onText]}>{d.weekday}</Text>
                      <Text style={[styles.num, on && styles.onText]}>{d.day}</Text>
                      <View style={[styles.mark, d.weekday === "Today" && styles.markToday]} />
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The window's days in month groups ("December 2026", "January 2027"), in order. */
export function byMonth(days: Day[]): { title: string; days: Day[] }[] {
  const out: { title: string; days: Day[] }[] = [];
  for (const d of days) {
    const [y, m] = d.key.split("-").map(Number);
    const title = `${MONTHS[m - 1]} ${y}`;
    if (out[out.length - 1]?.title !== title) out.push({ title, days: [] });
    out[out.length - 1].days.push(d);
  }
  return out;
}

const styles = StyleSheet.create({
  row: { gap: 6, paddingHorizontal: 20 },
  // Grows with the phone's text size instead of cutting "Today" or the date off (Android, text 1.6×).
  day: { minWidth: 54, minHeight: 60, paddingHorizontal: 6, paddingTop: 6, paddingBottom: 12, borderRadius: radius.md, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  dayOff: { backgroundColor: color.card, borderColor: color.line },
  dayOn: { backgroundColor: color.cedar, borderColor: color.cedar },
  more: { backgroundColor: color.card, borderColor: color.cedar, borderStyle: "dashed", gap: 2, paddingBottom: 6 },
  moreText: { fontFamily: font.semibold, fontSize: 12, color: color.cedar },
  weekday: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.4, color: color.ink3 },
  num: { fontFamily: font.score, fontSize: 21, lineHeight: 24, color: color.ink },
  onText: { color: color.onDark },
  mark: { position: "absolute", bottom: 5, width: 5, height: 5, borderRadius: 2.5 },
  markToday: { backgroundColor: color.redInk },
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { backgroundColor: color.ground, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.xl, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  // Seven to a row at normal text; at large text cells grow and wrap rather than cut a date.
  cell: { flexBasis: "12.5%", flexGrow: 0, minWidth: 48, minHeight: 60, paddingHorizontal: 4, paddingTop: 6, paddingBottom: 12, borderRadius: radius.md, alignItems: "center", justifyContent: "center", borderWidth: 1 },
});

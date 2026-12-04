import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { color, font, radius, space, TOUCH } from "../lib/theme";
import { haptic } from "../lib/haptics";
import { useWindowInsets } from "../lib/insets";

/**
 * The booking window as a strip of days (design standards v1): the selected day is filled emerald with the red
 * indicator under it. With `more`, a "More dates" tile after the strip opens every day of the window at once, so the
 * whole window is one tap away however far the strip scrolls (ChatGPT review, 4 Dec).
 */
export type Day = { key: string; weekday: string; day: string; a11y: string };

export function DateStrip({ days, selected, onSelect, disabled = false, more = false, windowNote }: {
  days: Day[]; selected: string; onSelect: (key: string) => void; disabled?: boolean; more?: boolean; windowNote?: string;
}) {
  const [open, setOpen] = useState(false);
  const pick = (k: string) => { haptic.select(); onSelect(k); };
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityRole="tablist">
        {days.map((d) => {
          const on = d.key === selected;
          return (
            <Pressable
              key={d.key}
              accessibilityRole="tab"
              accessibilityLabel={d.a11y}
              testID={`day-${d.key}`}
              accessibilityState={{ selected: on, disabled }}
              disabled={disabled}
              onPress={() => pick(d.key)}
              style={[styles.day, on ? styles.dayOn : styles.dayOff, disabled && !on && { opacity: 0.5 }]}
            >
              <Text numberOfLines={1} style={[styles.weekday, on && styles.onText]}>{d.weekday}</Text>
              <Text style={[styles.num, on && styles.onText]}>{d.day}</Text>
              <View style={[styles.mark, on && styles.markOn]} />
            </Pressable>
          );
        })}
        {more && (
          <Pressable accessibilityRole="button" accessibilityLabel={`More dates${windowNote ? `. ${windowNote}` : ""}`} testID="more-dates"
                     disabled={disabled} onPress={() => setOpen(true)} style={[styles.day, styles.more, disabled && { opacity: 0.5 }]}>
            <Icon name="calendar" size={20} color={color.cedar} />
            <Text numberOfLines={1} style={styles.moreText}>More</Text>
          </Pressable>
        )}
      </ScrollView>
      {more && open && <DateSheet open={open} days={days} selected={selected} note={windowNote} onClose={() => setOpen(false)} onSelect={(k) => { pick(k); setOpen(false); }} />}
    </>
  );
}

/** Every day of the booking window in one sheet, seven to a row. */
function DateSheet({ open, days, selected, note, onClose, onSelect }: { open: boolean; days: Day[]; selected: string; note?: string; onClose: () => void; onSelect: (k: string) => void }) {
  const insets = useWindowInsets();
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} testID="date-sheet">
        <View style={styles.head}>
          <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>Choose a date</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}><Icon name="close" size={22} /></Pressable>
        </View>
        {note ? <Text variant="secondary">{note}</Text> : null}
        <View style={styles.grid} accessibilityRole="radiogroup">
          {days.map((d) => {
            const on = d.key === selected;
            return (
              <Pressable key={d.key} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={d.a11y} testID={`sheet-day-${d.key}`}
                         onPress={() => onSelect(d.key)} style={[styles.cell, on ? styles.dayOn : styles.dayOff]}>
                <Text numberOfLines={1} style={[styles.weekday, on && styles.onText]}>{d.weekday}</Text>
                <Text style={[styles.num, on && styles.onText]}>{d.day}</Text>
                <View style={[styles.mark, on && styles.markOn]} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { gap: 6, paddingHorizontal: 20 },
  // Grows with the phone's text size instead of cutting "Today" or the date off (Android, text 1.6×).
  day: { minWidth: 54, minHeight: 60, paddingHorizontal: 6, paddingTop: 6, paddingBottom: 12, borderRadius: radius.md, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  dayOff: { backgroundColor: color.card, borderColor: color.line },
  dayOn: { backgroundColor: color.cedar, borderColor: color.cedar },
  more: { backgroundColor: color.card, borderColor: color.cedar, borderStyle: "dashed", gap: 2, paddingBottom: 6 },
  moreText: { fontFamily: font.semibold, fontSize: 12, color: color.cedar },
  weekday: { fontFamily: font.regular, fontSize: 13, lineHeight: 16, color: color.muted },
  num: { fontFamily: font.score, fontSize: 22, lineHeight: 24, color: color.ink },
  onText: { color: color.onDark },
  mark: { position: "absolute", bottom: 5, width: 24, height: 3, borderRadius: 2 },
  markOn: { backgroundColor: color.red },
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { backgroundColor: color.ground, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.xl, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { width: "13%", minWidth: 44, minHeight: 60, paddingTop: 6, paddingBottom: 12, borderRadius: radius.md, alignItems: "center", justifyContent: "center", borderWidth: 1 },
});

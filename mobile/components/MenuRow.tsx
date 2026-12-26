import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Icon, type IconName } from "./Icon";
import { tr } from "../lib/i18n";
import { color, elevation, radius, space, TOUCH } from "../lib/theme";

/**
 * UX simplification (Paul, 26 Dec): one list style for Profile, Settings and Club & coaching. A row is an icon, a short
 * label, an optional value on the far side and a chevron; no caption under obvious items. Rows sit together in one
 * card (MenuGroup) with hairline dividers instead of each being its own panel. The screen-reader label can say more
 * than the visible words (`a11yLabel`).
 */
export function MenuRow({ icon, label, value, onPress, testID, a11yLabel, tone = "normal", chevron = true }: {
  icon: IconName; label: string; value?: string | null; onPress: () => void; testID?: string; a11yLabel?: string;
  tone?: "normal" | "danger"; chevron?: boolean;
}) {
  const ink = tone === "danger" ? color.danger : color.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11yLabel ?? (value ? `${tr(label)}, ${value}` : tr(label))} onPress={onPress} testID={testID}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.pressed }]}>
      <Icon name={icon} size={22} color={tone === "danger" ? color.danger : color.cedarDeep} />
      <Text variant="body" style={[s.label, { color: ink }]}>{label}</Text>
      {value ? <Text variant="secondary" style={s.value} numberOfLines={1}>{value}</Text> : null}
      {chevron ? <Icon name="chevronRight" size={20} color={color.ink3} /> : null}
    </Pressable>
  );
}

/** Rows in one card, separated by hairlines; `title` is a small section heading above the card. */
export function MenuGroup({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  const rows = Children.toArray(children).filter((c) => isValidElement(c));
  if (rows.length === 0) return null;
  return (
    <View style={s.group} testID={testID}>
      {title ? <Text variant="eyebrow" accessibilityRole="header" style={s.title}>{title}</Text> : null}
      <View style={s.card}>
        {rows.map((r, i) => (
          <Fragment key={i}>{i > 0 ? <View style={s.divider} /> : null}{r}</Fragment>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  group: { gap: space.sm },
  title: {},
  card: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: "hidden", ...elevation.card },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 8, paddingHorizontal: space.lg, paddingVertical: space.sm },
  label: { flex: 1, flexShrink: 1 },
  value: { flexShrink: 1, maxWidth: "45%" },   // after the flexible label: the far edge in either direction
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginStart: space.lg + 22 + space.md },
});

import type { ReactNode } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { Text } from "../Text";
import { Icon, type IconName } from "../Icon";
import { color, radius, space, TOUCH, elevation } from "../../lib/theme";
import type { Figure } from "../../lib/desk/types";
import { sampleText } from "../../lib/desk/sampleBundle";
import { STATE_WORDS, stateText, type BookingStateKey } from "../../lib/desk/states";

/** Every screen showing sample data says so, at the top, in words (never mistaken for a real club). */
export function SampleBanner() {
  if (!sampleText) return null;   // release bundles carry no sample (lib/desk/sampleBundle.ts)
  return (
    <View style={s.sample} accessibilityRole="text" accessibilityLabel={sampleText.bannerA11y}>
      <Text variant="label" style={{ color: color.warnInk }}>{sampleText.banner}</Text>
    </View>
  );
}

/** A feature whose server function does not exist yet: said plainly, never shown as zero or empty. */
export function NotYet({ title, body }: { title: string; body: string }) {
  return (
    <View style={s.notYet} accessibilityRole="summary">
      <Icon name="info" size={22} color={color.muted} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text variant="strong">{title}</Text>
        <Text variant="secondary">{body}</Text>
      </View>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function SectionTitle({ children, action, onAction }: { children: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.sectionRow}>
      <Text variant="eyebrow" accessibilityRole="header">{children}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={action} hitSlop={12} style={{ minHeight: TOUCH, justifyContent: "center" }}>
          <Text variant="label" style={{ color: color.cedarDeep }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const usd = (cents: number) => `$${(cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

/** One figure: its value in scoreboard type, or "Not available" with the server's reason (never 0). */
export function Stat({ label, figure, format = (n) => String(n), note }: { label: string; figure: Figure; format?: (n: number) => string; note?: string }) {
  const v = figure.value;
  const a11y = v === null ? `${label}: not available, ${(figure as { reason: string }).reason}` : `${label}: ${format(v)}${note ? `, ${note}` : ""}`;
  return (
    <View style={s.stat} accessible accessibilityLabel={a11y}>
      <Text variant="caption">{label}</Text>
      {v === null
        ? <><Text variant="strong" style={{ color: color.muted }}>Not available</Text><Text variant="caption" numberOfLines={2}>{(figure as { reason: string }).reason}</Text></>
        : <><Text variant="score" style={{ fontSize: 26, lineHeight: 30 }}>{format(v)}</Text>{note ? <Text variant="caption">{note}</Text> : null}</>}
    </View>
  );
}

/** A large, plain shortcut: icon, words, and a 48 pt target. */
export function Shortcut({ icon, label, onPress, testID }: { icon: IconName; label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.shortcut, pressed && { opacity: 0.85 }]}>
      <Icon name={icon} size={22} color={color.onDark} />
      <Text variant="label" style={{ color: color.onDark }} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

/** A row in a list of settings or tools: label, optional detail, chevron. */
export function Row({ label, detail, onPress, icon, leading, testID, last }: { label: string; detail?: string; onPress?: () => void; icon?: IconName; leading?: React.ReactNode; testID?: string; last?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} testID={testID} accessibilityRole={onPress ? "button" : "text"} accessibilityLabel={detail ? `${label}, ${detail}` : label}
      style={({ pressed }) => [s.row, !last && s.rowLine, pressed && onPress && { backgroundColor: color.ground }]}>
      {leading ?? (icon ? <Icon name={icon} size={20} color={color.cedarDeep} /> : null)}
      <View style={{ flex: 1 }}>
        <Text variant="strong">{label}</Text>
        {detail ? <Text variant="secondary">{detail}</Text> : null}
      </View>
      {onPress ? <Icon name="chevronRight" size={20} color={color.muted} /> : null}
    </Pressable>
  );
}

/** A status chip with words and a marker shape, so it never depends on colour. Booking states use lib/desk/states.ts. */
export function StatusChip({ kind }: { kind: BookingStateKey | "walk_in" | "closed" | "paid" | "unpaid" }) {
  const look: Record<string, { bg: string; fg: string }> = {
    confirmed: { bg: color.cedar, fg: color.onDark },
    arrived: { bg: color.cedarSoft, fg: color.cedarDeep },
    played: { bg: color.card, fg: color.ink },
    completed: { bg: color.card, fg: color.ink },
    ended: { bg: color.ground, fg: color.ink },
    no_show: { bg: color.booked, fg: color.onDark },
    hold: { bg: color.warnSoft, fg: color.ink },
    cancelled: { bg: color.dangerSoft, fg: color.danger },
    walk_in: { bg: color.ground, fg: color.ink },
    closed: { bg: color.track, fg: color.ink },
    paid: { bg: color.cedarSoft, fg: color.cedarDeep },
    unpaid: { bg: color.warnSoft, fg: color.warnInk },
  };
  const words: Record<string, string> = { walk_in: "▲ Walk-in", closed: "▨ Closed", paid: "✓ Collected in full", unpaid: "! Not collected" };
  const t = kind in STATE_WORDS ? stateText(kind as BookingStateKey) : words[kind];
  return (
    <View style={[s.chip, { backgroundColor: look[kind].bg, borderWidth: 1, borderColor: kind === "played" || kind === "completed" || kind === "ended" ? color.ink : "transparent" }]}>
      <Text variant="caption" style={{ color: look[kind].fg, fontFamily: "Inter_600SemiBold" }}>{t}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  sample: { backgroundColor: color.warnSoft, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.line },
  notYet: { flexDirection: "row", gap: space.md, padding: space.lg, backgroundColor: color.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, borderStyle: "dashed" },
  card: { backgroundColor: color.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.sm, ...elevation.card },
  sectionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: space.lg, marginBottom: space.xs },
  stat: { flex: 1, minWidth: 140, backgroundColor: color.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.md, gap: 2 },
  shortcut: { flex: 1, minWidth: 140, minHeight: 64, backgroundColor: color.cedar, borderRadius: radius.md, padding: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  chip: { alignSelf: "flex-start", borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2 },
});

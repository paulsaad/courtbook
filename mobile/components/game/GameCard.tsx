import { tr, trParts, trList } from "../../lib/i18n";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "../Text";
import { Icon } from "../Icon";
import { FitPill } from "./FitPill";
import { SlotDots } from "./SlotDots";
import { boardCard, NO_COURT } from "../../lib/gameFormat";

import { color, font, radius, space, elevation } from "../../lib/theme";
import type { OpenGameRow } from "../../lib/gameTypes";
import { useSportName } from "../../lib/sportNames";

/**
 * One game on the Find a game board (approved Stitch export 14, "time first"). The whole card is one
 * button that opens the game; "Join" / "Ask to join" is a label saying how joining works, not an
 * action. Screen readers hear one sentence (boardCard's a11y). Everything shown comes from the row
 * open_matches returned — nothing is computed about permissions here.
 */
export function GameCard({ row, onPress, now, label: forced }: { row: OpenGameRow; onPress: () => void; now?: Date; label?: string }) {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const c = boardCard(row, now, undefined, sportLabel);
  const noCourt = c.court === NO_COURT;
  const label = forced ?? (c.joined ? "Joined" : c.join);
  const green = !forced && row.join_mode === "open" && !c.joined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={trList(forced ? [...c.a11yParts, forced] : c.a11yParts, ", ")}
      accessibilityHint={tr("Opens the game")}
      onPress={onPress}
      testID={`game-card-${row.match_id}`}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <View style={styles.when}>
          <View style={styles.eyebrowRow}>
            <Text variant="eyebrow" style={styles.eyebrow} noTranslate>{trParts([sportLabel(row.sport), c.when.day])}</Text>
          </View>
          <Text style={styles.time}>{c.when.time}</Text>
        </View>
        <View style={[styles.mode, green ? styles.modeOpen : null]}>
          <Text style={[styles.modeText, green ? styles.modeTextOpen : null]}>{label}</Text>
        </View>
      </View>

      <View style={{ gap: 2 }}>
        {/* M4 (26 Dec): the club's and court's names are the club's own words (never looked up); the town, the sport,
            the day and the level are translated each on its own, as one joined line matched no catalogue sentence */}
        <Text style={styles.club} noTranslate>{row.town ? `${row.club_name} · ${tr(row.town)}` : row.club_name}</Text>
        <Text variant="secondary" noTranslate>{noCourt ? tr(c.level) : `${c.court} · ${tr(c.level)}`}</Text>
        {noCourt ? <Text variant="secondary" testID="no-court">{NO_COURT}</Text> : null}
      </View>

      <FitPill text={c.fit.text} tone={c.fit.tone} />

      <View style={styles.panel}>
        <SlotDots filled={c.spots.filled} capacity={c.spots.capacity} text={c.spots.text} />
        {c.organiser || c.note ? (
          <View style={styles.organiser}>
            <Icon name="chat" size={18} color={color.muted} />
            <Text style={styles.organiserText}>
              {c.organiser ? <Text style={styles.organiserName}>{c.organiser}</Text> : null}
              {c.organiser && c.note ? " · " : null}
              {c.note ?? null}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md, ...elevation.card },
  pressed: { backgroundColor: color.pressed },
  top: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", columnGap: space.sm, rowGap: space.xs },
  when: { flexShrink: 1, minWidth: 160 },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  eyebrow: { flexShrink: 1, color: color.cedar },   // sport headings in emerald, never red (review, 4 Dec)
  time: { fontFamily: font.score, fontSize: 26, lineHeight: 30, color: color.ink },   // Inter is ~25% wider than the former narrow face (3 Dec)
  mode: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.rule, borderWidth: 1, borderColor: color.line },
  modeOpen: { backgroundColor: color.cedarSoft, borderColor: "#BFDFCB" },
  modeText: { fontFamily: font.semibold, fontSize: 13, lineHeight: 17, color: color.muted },
  modeTextOpen: { color: color.cedarDeep },
  club: { fontFamily: font.display, fontSize: 18, lineHeight: 23, color: color.ink },
  panel: { backgroundColor: color.panel, borderRadius: radius.md, padding: space.md, gap: space.sm },
  organiser: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  organiserText: { flex: 1, fontFamily: font.regular, fontSize: 15, lineHeight: 20, color: color.ink },
  organiserName: { fontFamily: font.semibold },
});

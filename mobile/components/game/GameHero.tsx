import { tr, trList } from "../../lib/i18n";
import { StyleSheet, View } from "react-native";
import { Text } from "../Text";
import { Icon } from "../Icon";
import { SportMark } from "../SportMark";

import { NO_COURT } from "../../lib/gameFormat";
import { color, elevation, font, radius, space } from "../../lib/theme";
import type { DetailSection } from "../../lib/gameScreens";
import { deviceTimeZone, zoneNote } from "../../lib/timeLabels";
import { useSportName } from "../../lib/sportNames";
import { APP_NAME } from "../../lib/brand";

/** Like the booking ticket: the time stays on one line and follows text size only this far (F7). */
export const HERO_TIME_MAX_SCALE = 1.2;
/** The smaller end time follows text size further (it is short and has room). */
export const HERO_END_MAX_SCALE = 1.4;

/** "18:00–19:30" → { start: "18:00", end: "19:30" } (shown as the booking confirmation does: start, then "to 19:30"). */
export function heroTimeParts(time: string): { start: string; end?: string } {
  const [start, end] = time.split("–").map((x) => x.trim());
  return end ? { start, end } : { start };
}

type Hero = Extract<DetailSection, { kind: "hero" }>;

/**
 * The game's summary card (Direction A+ revision 2, Paul 13 Dec; was the night-green hero with a red edge): a white
 * card with the sport in an emerald tint tile and the date, the time (600), the status and levels as pills, then the
 * club and the court. A game with no court booked through CourtBook says so in
 * those words (P1); after a cancelled booking the court line says the same, never a struck-out court.
 */
export function GameHero({ hero }: { hero: Hero }) {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const place = [hero.club, hero.town].filter(Boolean).join(" · ");
  const times = heroTimeParts(hero.when.time);
  const zone = zoneNote(hero.tz ?? "Asia/Beirut", deviceTimeZone(), Date.now());   // D4: testers abroad
  const a11yParts = [sportLabel(hero.sport), ...hero.when.a11y.split(", "), hero.statusLabel, place, hero.courtText].filter((x): x is string => !!x);
  return (
    <View style={styles.card} accessible accessibilityLabel={trList(a11yParts, ", ")} testID="game-hero">
      <View style={styles.body}>
        <View style={styles.topRow}>
          <View style={styles.eyebrowRow}>
            <View style={styles.sportTile}><SportMark sport={hero.sport} size={18} color={color.cedarDeep} /></View>
            <Text style={styles.eyebrow}>{`${sportLabel(hero.sport)} · ${hero.dateLine}`}</Text>
          </View>
          <View style={styles.levels}><Text style={styles.levelsText}>{hero.levels ?? "All levels"}</Text></View>
        </View>
        <View style={styles.timeRow}>
          {/* Review 3 Dec (final): the booking confirmation's hierarchy. The start time large, "to <end>" smaller on the
              line below, always: two lines by design, never one line that might not fit. Nothing is cut or shrunk; if
              the duration does not fit beside the times (narrow phone, large text) it moves under them. */}
          <View style={styles.times} testID="game-hero-time">
            <Text style={styles.time} testID="game-hero-start" maxFontSizeMultiplier={HERO_TIME_MAX_SCALE}>{times.start}</Text>
            {times.end ? <Text style={styles.end} testID="game-hero-end" maxFontSizeMultiplier={HERO_END_MAX_SCALE}>{`to\u00A0${times.end}`}</Text> : null}
          </View>
          {hero.minutes ? <Text style={styles.minutes} testID="game-hero-minutes">{`${hero.minutes}\u00A0min`}</Text> : null}
        </View>
        {zone ? <Text variant="caption" testID="zone-note">{zone}</Text> : null}
        <View style={styles.status} testID="game-status"><Text style={styles.statusText}>{hero.statusLabel}</Text></View>
        <View style={styles.rule} />
        {place ? (
          <View style={styles.line}>
            <Icon name="pin" size={18} color={color.muted} />
            <Text style={styles.club}>{place}</Text>
          </View>
        ) : null}
        <View style={styles.line} testID="game-court">
          <Icon name={hero.booked ? "checkCircle" : "court"} size={18} color={hero.booked ? color.ok : color.muted} />
          <Text style={[styles.court, !hero.booked && styles.courtMuted]}>
            {hero.booked ? `${hero.courtText} · Booked through ${APP_NAME}` : NO_COURT}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, ...elevation.card },
  body: { padding: space.lg, gap: space.sm },
  topRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.sm, rowGap: space.xs },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  sportTile: { width: 40, height: 40, borderRadius: radius.slot, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },
  eyebrow: { flexShrink: 1, fontFamily: font.semibold, fontSize: 15, lineHeight: 20, color: color.ink },
  levels: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.statusPill, backgroundColor: color.cedarSoft },
  levelsText: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, color: color.emInk },
  timeRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", columnGap: space.md, rowGap: space.xs, marginTop: space.xs },
  times: { flexGrow: 1, flexShrink: 0 },
  time: { fontFamily: font.score, fontSize: 34, lineHeight: 40, color: color.ink, fontVariant: ["tabular-nums"] },
  end: { fontFamily: font.scoreSemi, fontSize: 20, lineHeight: 26, color: color.muted },
  minutes: { fontFamily: font.medium, fontSize: 15, lineHeight: 24, color: color.muted },
  status: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.statusPill, backgroundColor: color.surface2, borderWidth: 1, borderColor: color.line },
  statusText: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, color: color.muted },
  rule: { height: 1, backgroundColor: color.line, marginVertical: space.xs },
  line: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  club: { flex: 1, fontFamily: font.medium, fontSize: 15, lineHeight: 21, color: color.ink },
  court: { flex: 1, fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.ink },
  courtMuted: { fontFamily: font.regular, color: color.muted },
});

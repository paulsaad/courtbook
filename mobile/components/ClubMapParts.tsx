import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { hhmm } from "@shared/time";
import { distanceLabel } from "@shared/places";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { CourtLines } from "./CourtLines";
import { useClubCovers } from "../lib/clubInfo";
import { useSportName } from "../lib/sportNames";
import { clusterLabel, markerLabel, type Cluster, type MapClub } from "../lib/clubMap";
import { color, font, radius, space, TOUCH } from "../lib/theme";

/**
 * WS1/WS5: what the map shows around the map itself, shared by the native map (ClubMap.tsx) and the web preview
 * (ClubMap.web.tsx). The preview card sits at the bottom; the zoom and recentre controls sit at the top right, so the
 * card never covers them.
 */

/** Opens the existing club page, exactly as a list card does: the booking journey is unchanged (booking_quote,
 *  reserve_quoted). */
export function openClub(c: MapClub, date: string, sport: string | null) {
  router.push({ pathname: "/club/[id]", params: { id: c.id, name: c.name, date, ...(sport ? { sport } : {}) } });
}

/** The preview may use the map's height minus the controls row: it never covers + − and recentre. */
export const previewMax = (mapHeight: number) => Math.max(120, mapHeight - 64);

/** The marker's look: emerald with free times, grey without; a count when several clubs share the spot. */
export function MarkerBody({ cluster, selected }: { cluster: Cluster; selected: boolean }) {
  const n = cluster.clubs.length, free = cluster.clubs.some((c) => c.free);
  return (
    <View style={[styles.pin, free ? styles.pinFree : styles.pinNone, selected && styles.pinSelected]}>
      {n > 1 ? <Text style={[styles.pinText, !free && styles.pinTextNone]} maxFontSizeMultiplier={1.2}>{String(n)}</Text>
        : <Icon name="court" size={16} color={free ? color.onDark : color.muted} />}
    </View>
  );
}
export const markerA11y = (cl: Cluster, timeOf: (iso: string) => string) => (cl.clubs.length > 1 ? clusterLabel(cl) : markerLabel(cl.clubs[0], timeOf));

export function MapControls({ onZoomIn, onZoomOut, onRecenter, recenterLabel }: { onZoomIn: () => void; onZoomOut: () => void; onRecenter: () => void; recenterLabel: string }) {
  return (
    <View style={styles.controls} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={onZoomIn} style={styles.ctrl} testID="map-zoom-in"><Text style={styles.ctrlText}>+</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={onZoomOut} style={styles.ctrl} testID="map-zoom-out"><Text style={styles.ctrlText}>−</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={recenterLabel} onPress={onRecenter} style={styles.ctrl} testID="map-recenter"><Icon name="compass" size={20} color={color.cedar} /></Pressable>
    </View>
  );
}

/** The card for one club (or the short list for a cluster). The free times are a reading, not a reservation. */
export function MapPreview({ cluster, date, sport, onClose, onPick, maxHeight }: { cluster: Cluster; date: string; sport: string | null; onClose: () => void; onPick: (c: MapClub) => void; maxHeight: number }) {
  const sportName = useSportName();
  if (cluster.clubs.length > 1) {
    return (
      <View style={[styles.card, { maxHeight }]} testID="map-preview-cluster">
        <View style={styles.cardHead}>
          <Text variant="strong" style={{ flex: 1 }}>{`${cluster.clubs.length} clubs here`}</Text>
          <CloseButton onClose={onClose} />
        </View>
        <ScrollView style={{ flexGrow: 0 }} nestedScrollEnabled>
        {cluster.clubs.slice(0, 6).map((c) => (
          <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={markerLabel(c, (s) => hhmm(s, c.timezone))} onPress={() => onPick(c)} style={styles.row}>
            <View style={[styles.dot, c.free ? styles.pinFree : styles.pinNone]} />
            <Text style={{ flex: 1 }}>{c.name}</Text>
            <Text variant="secondary">{c.free ? `from ${hhmm(c.starts[0], c.timezone)}` : "nothing free"}</Text>
          </Pressable>
        ))}
        {cluster.clubs.length > 6 ? <Text variant="secondary">{`and ${cluster.clubs.length - 6} more: zoom in or use the list`}</Text> : null}
        </ScrollView>
      </View>
    );
  }
  const c = cluster.clubs[0];
  return <ClubPreview club={c} date={date} sport={sport} sportName={sportName} onClose={onClose} maxHeight={maxHeight} />;
}

function ClubPreview({ club: c, date, sport, sportName, onClose, maxHeight }: { club: MapClub; date: string; sport: string | null; sportName: (s: string) => string; onClose: () => void; maxHeight: number }) {
  // only the selected club's picture is fetched (WS4: never every marker's)
  const covers = useClubCovers([c.id]);
  const cover = covers.data?.get(c.id) ?? null;
  const dist = c.km !== null ? distanceLabel(c.km) : null;
  const sports = c.sports.map(sportName).join(", ");
  const from = sport ? null : c.priceFrom;
  return (
    <ScrollView style={[styles.card, { maxHeight }]} contentContainerStyle={{ gap: 8 }} testID="map-preview" nestedScrollEnabled>
      <View style={styles.cardHead}>
        <View style={styles.thumb}>
          {cover ? <Image source={{ uri: cover }} style={styles.thumbImg} contentFit="cover" accessible={false} /> : <CourtLines opacity={0.3} width={56} height={56} right={0} top={0} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="strong">{c.name}</Text>
          <Text variant="secondary">{[dist?.text, c.town, sports].filter(Boolean).join(" · ")}</Text>
          {from !== null ? <Text variant="secondary">{`from $${from}/h`}</Text> : null}
          {c.isDemo ? <Text variant="caption">Demo club, not a real venue</Text> : null}
        </View>
        <CloseButton onClose={onClose} />
      </View>
      <Text testID="map-preview-free" style={c.free ? styles.freeText : styles.noneText}>
        {c.free ? `${c.courtCount} ${c.courtCount === 1 ? "court" : "courts"} with free times · first at ${hhmm(c.starts[0], c.timezone)}` : "No free times on this day"}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={c.free ? `See times and book at ${c.name}` : `Open ${c.name}`} onPress={() => openClub(c, date, sport)} style={styles.cta} testID="map-preview-open">
        <Text style={styles.ctaText}>{c.free ? "See times and book" : "Open club"}</Text>
      </Pressable>
    </ScrollView>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Close the club preview" onPress={onClose} hitSlop={8} style={styles.close} testID="map-preview-close">
      <Text style={{ fontSize: 20, color: color.muted }}>✕</Text>
    </Pressable>
  );
}

/** Above the map: what is drawn, what is not, and that free times are a reading. */
export function MapNotes({ placed, unplaced, freshness, outside, onShowList }: { placed: number; unplaced: number; freshness: string; outside: boolean; onShowList: () => void }) {
  return (
    <View style={styles.notes} testID="map-notes">
      <Text variant="caption">{freshness}</Text>
      {outside ? <Text variant="caption" testID="map-outside">You seem to be outside Lebanon, so the map shows all of Lebanon.</Text> : null}
      {unplaced > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${unplaced} ${unplaced === 1 ? "club has" : "clubs have"} no map point. Show the list`} onPress={onShowList} testID="map-unplaced">
          <Text variant="caption" style={{ color: color.cedar, textDecorationLine: "underline" }}>{`${unplaced} ${unplaced === 1 ? "club isn't" : "clubs aren't"} on the map (no map point yet): see the list`}</Text>
        </Pressable>
      ) : null}
      {placed === 0 && unplaced === 0 ? <Text testID="map-empty">No clubs match these choices. Try another day, sport or area.</Text> : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  pin: { minWidth: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, borderWidth: 2 },
  pinFree: { backgroundColor: color.cedar, borderColor: color.card },
  pinNone: { backgroundColor: color.card, borderColor: color.line },
  pinSelected: { transform: [{ scale: 1.2 }], borderColor: color.red ?? color.cedarDeep },
  pinText: { fontFamily: font.semibold, fontSize: 14, color: color.onDark },
  pinTextNone: { color: color.muted },
  // one row at the top right: the preview card (bottom) never reaches it, even on a 280 dp map (A17 with every filter)
  controls: { position: "absolute", top: space.sm, right: space.sm, gap: 8, flexDirection: "row" },
  ctrl: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: color.card, borderWidth: 1, borderColor: color.line, alignItems: "center", justifyContent: "center" },
  ctrlText: { fontFamily: font.semibold, fontSize: 22, color: color.cedar },
  card: { position: "absolute", left: space.sm, right: space.sm, bottom: space.sm, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: 14, gap: 8 },
  cardHead: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  thumb: { width: 56, height: 56, borderRadius: 12, backgroundColor: color.cedarDeep, overflow: "hidden" },
  thumbImg: { width: 56, height: 56 },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginTop: -10, marginRight: -10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: TOUCH },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  freeText: { fontFamily: font.semibold, color: color.cedar },
  noneText: { fontFamily: font.regular, color: color.muted },
  cta: { minHeight: TOUCH, borderRadius: radius.pill, backgroundColor: color.cedar, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  ctaText: { fontFamily: font.semibold, fontSize: 16, color: color.onDark },
  notes: { paddingHorizontal: 20, paddingVertical: space.sm, gap: 4 },
});

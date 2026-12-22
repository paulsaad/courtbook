import { perHour, tr } from "../lib/i18n";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { hhmm } from "@shared/time";
import { distanceLabel } from "@shared/places";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { useClubCovers, useClubLogos } from "../lib/clubInfo";
import { ClubThumb } from "./ClubLogo";
import { useSportName } from "../lib/sportNames";
import { clusterLabel, markerLabel, type Cluster, type MapClub } from "../lib/clubMap";
import { MAP_CREDIT_LINKS } from "../lib/mapStyle";
import { openLegalPage } from "../lib/legal";
import type { ClubDay } from "../lib/courts";
import { color, font, radius, space, TOUCH, elevation } from "../lib/theme";

/**
 * WS1/WS5: what the map shows around the map itself, shared by the native map (ClubMap.tsx) and the web preview
 * (ClubMap.web.tsx). Layout (12 Dec): NOTHING is drawn over the map. The legend and the zoom and recentre controls are a
 * toolbar above it; the preview card opens below it and the map gets shorter (never under MAP_MIN_VISIBLE). So no
 * marker is ever hidden under a control or the card, the provider's logo and legal link (Google bottom left, Apple
 * bottom) are never covered, and large text grows the toolbar and the card instead of overlapping the map.
 */

/** Opens the existing club page, exactly as a list card does: the booking journey is unchanged (booking_quote,
 *  reserve_quoted). */
export function openClub(c: MapClub, date: string, sport: string | null) {
  router.push({ pathname: "/club/[id]", params: { id: c.id, name: c.name, date, ...(sport ? { sport } : {}) } });
}

/** The card never takes more than this share of the window; past it, the card scrolls. */
export const previewMax = (windowHeight: number) => Math.max(200, Math.round(windowHeight * 0.55));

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

/** Directly under the map, always visible: the map data credits (OpenStreetMap's attribution guideline). */
export function MapCredits() {
  return (
    <View style={styles.credits} testID="map-credits">
      {MAP_CREDIT_LINKS.map((l, i) => (
        <Pressable key={l.url} accessibilityRole="link" accessibilityLabel={`Map data: ${l.label.replace("©", "copyright")}. Opens ${new URL(l.url).host}`}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }} onPress={() => void openLegalPage(l.url)} testID={`map-credit-${i}`}>
          <Text variant="caption" style={{ color: color.muted, textDecorationLine: "underline" }} maxFontSizeMultiplier={1.4}>{l.label}</Text>
        </Pressable>
      )).flatMap((el, i) => i === 0 ? [el] : [<Text key={`sep${i}`} variant="caption" style={{ color: color.muted }} maxFontSizeMultiplier={1.4} importantForAccessibility="no"> · </Text>, el])}
    </View>
  );
}

/** Above the map: the legend (left, wraps with large text) and the controls (right). Never over the map. */
export function MapControls({ onZoomIn, onZoomOut, onRecenter, recenterLabel, onLayout }: { onZoomIn: () => void; onZoomOut: () => void; onRecenter: () => void; recenterLabel: string; onLayout?: (h: number) => void }) {
  return (
    <View style={styles.toolbar} testID="map-toolbar" onLayout={(e) => onLayout?.(Math.round(e.nativeEvent.layout.height))}>
      <View style={styles.legend} testID="map-legend" accessible accessibilityLabel={tr("Green markers: free times. Grey markers: no free times on this day.")}>
        <View style={styles.legendItem}><View style={[styles.dot, styles.pinFree]} /><Text variant="caption">Free times</Text></View>
        <View style={styles.legendItem}><View style={[styles.dot, styles.pinNone]} /><Text variant="caption">None this day</Text></View>
      </View>
      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr("Zoom in")} onPress={onZoomIn} style={styles.ctrl} testID="map-zoom-in"><Text style={styles.ctrlText} maxFontSizeMultiplier={1.3}>+</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={tr("Zoom out")} onPress={onZoomOut} style={styles.ctrl} testID="map-zoom-out"><Text style={styles.ctrlText} maxFontSizeMultiplier={1.3}>−</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={recenterLabel} onPress={onRecenter} style={styles.ctrl} testID="map-recenter"><Icon name="compass" size={20} color={color.cedar} /></Pressable>
      </View>
    </View>
  );
}

/** The card for one club (or the short list for a cluster). The free times are a reading, not a reservation. */
export function MapPreview({ cluster, date, sport, onClose, onPick, maxHeight, onLayout }: { cluster: Cluster; date: string; sport: string | null; onClose: () => void; onPick: (c: MapClub) => void; maxHeight: number; onLayout?: (h: number) => void }) {
  const sportName = useSportName();
  if (cluster.clubs.length > 1) {
    return (
      <View style={[styles.card, { maxHeight }]} testID="map-preview-cluster" onLayout={(e) => onLayout?.(Math.round(e.nativeEvent.layout.height))}>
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
  return <ClubPreview club={c} date={date} sport={sport} sportName={sportName} onClose={onClose} maxHeight={maxHeight} onLayout={onLayout} />;
}

function ClubPreview({ club: c, date, sport, sportName, onClose, maxHeight, onLayout }: { club: MapClub; date: string; sport: string | null; sportName: (s: string) => string; onClose: () => void; maxHeight: number; onLayout?: (h: number) => void }) {
  // only the selected club's picture is fetched (WS4: never every marker's)
  const covers = useClubCovers([c.id]);
  const cover = covers.data?.get(c.id) ?? null;
  const logos = useClubLogos([c.id]);
  const dist = c.km !== null ? distanceLabel(c.km) : null;
  const sports = c.sports.map(sportName).join(", ");
  const from = sport ? null : c.priceFrom;
  return (
    <ScrollView style={[styles.card, { maxHeight }]} contentContainerStyle={{ gap: 8 }} testID="map-preview" nestedScrollEnabled onLayout={(e) => onLayout?.(Math.round(e.nativeEvent.layout.height))}>
      <View style={styles.cardHead}>
        <ClubThumb name={c.name} cover={cover} logo={logos.data?.get(c.id) ?? null} size={56} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="strong">{c.name}</Text>
          <Text variant="secondary">{[dist?.text, c.town, sports].filter(Boolean).join(" · ")}</Text>
          {from !== null ? <Text variant="secondary">{`from ${perHour(`$${from}`)}`}</Text> : null}
          {c.isDemo ? <Text variant="caption">Demo club, not a real venue</Text> : null}
        </View>
        <CloseButton onClose={onClose} />
      </View>
      <Text testID="map-preview-free" style={c.free ? styles.freeText : styles.noneText}>
        {c.free ? `${c.courtCount} ${c.courtCount === 1 ? "court" : "courts"} with free times · first at ${hhmm(c.starts[0], c.timezone)}` : "No free times on this day"}
      </Text>
      {/* the reading time is under the map (13 Dec); the card keeps the promise visible where the player decides */}
      {c.free ? <Text variant="caption" testID="map-preview-checked">Free times are checked again when you book.</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={c.free ? `See times and book at ${c.name}` : `Open ${c.name}`} onPress={() => openClub(c, date, sport)} style={styles.cta} testID="map-preview-open">
        <Text style={styles.ctaText}>{c.free ? "See times and book" : "Open club"}</Text>
      </Pressable>
    </ScrollView>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr("Close the club preview")} onPress={onClose} hitSlop={8} style={styles.close} testID="map-preview-close">
      <Text style={{ fontSize: 20, color: color.muted }}>✕</Text>
    </Pressable>
  );
}

/**
 * Above the map: what is drawn, what is not, and that free times are a reading.
 * 12 Dec (item 4): the list shows only clubs WITH free times; the map also shows clubs without any on this day (grey),
 * so a player sees every club near them. A club without a map point is never guessed onto the map: it is listed here,
 * by name, whether or not it has free times (the list alone would miss one with none), and opens its club page.
 */
export const UNPLACED_SHOWN = 8;
/** Above the map, kept to what changes what the player sees (13 Dec: the reading time moved under the map, so the map
 *  starts right under the folded filter bar): abroad, empty, and a one-line pointer to clubs listed under the map. */
export function MapNotes({ placed, unplaced, outside, loading = false, failed = false, pointsFailed = false }: { placed: number; unplaced: number; outside: boolean; loading?: boolean; failed?: boolean; pointsFailed?: boolean }) {
  // 16 Dec (WS1): the map is always drawn; these lines say what it can and cannot show, above it.
  // Review of #501 (M2/M3): when the clubs or their locations could not be read, the error beside the map says so;
  // nothing here may claim "no clubs match", "loading" or "not on the map yet" about data that was never read.
  // (second review) the club list failing hides everything (its error says so); the LOCATIONS failing only hides the
  // claims about map points: "no clubs match" (known without points) and "loading" (the list) still show
  if (failed) loading = false;
  const none = !failed && !loading && placed === 0 && unplaced === 0;
  const notYet = !failed && !pointsFailed && !loading && placed === 0 && unplaced > 0;
  const some = !failed && !pointsFailed && !loading && placed > 0 && unplaced > 0;
  if (!outside && !loading && !none && !notYet && !some) return null;
  return (
    <View style={styles.notes} testID="map-notes">
      {outside ? <Text variant="caption" testID="map-outside">You seem to be outside Lebanon, so the map shows all of Lebanon.</Text> : null}
      {loading ? <Text variant="caption" testID="map-loading">Loading clubs for the map…</Text> : null}
      {some ? <Text variant="caption" testID="map-unplaced-hint">{`${unplaced} ${unplaced === 1 ? "club isn't" : "clubs aren't"} on the map yet: listed under the map.`}</Text> : null}
      {notYet ? <Text variant="caption" testID="map-none-placed">{`${unplaced === 1 ? "The club that matches isn't" : `The ${unplaced} clubs that match aren't`} on the map yet: listed under the map.`}</Text> : null}
      {none ? <Text testID="map-empty">No clubs match these choices. Try another day, sport or area.</Text> : null}
    </View>
  );
}

/** Under the map: what grey means, and every club without a map point, by name (with or without free times). */
export function MapBelow({ placed, unplaced, date, sport, timeOf, freshness, pointsFailed = false }: { placed: number; unplaced: ClubDay[]; date: string; sport: string | null; timeOf: (c: ClubDay) => string; freshness: string; pointsFailed?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? unplaced : unplaced.slice(0, UNPLACED_SHOWN);
  return (
    <View style={[styles.notes, { paddingBottom: space.lg }]} testID="map-below">
      <Text variant="caption" testID="map-freshness">{freshness}</Text>
      {placed > 0 ? <Text variant="caption" testID="map-grey-note">Grey markers are clubs with no free times on this day. The list shows only clubs with free times.</Text> : null}
      {unplaced.length > 0 ? (
        <View testID="map-unplaced" style={{ gap: 2, paddingTop: 4 }}>
          <Text variant="caption">{pointsFailed ? `${unplaced.length === 1 ? "The club" : `The ${unplaced.length} clubs`} (locations not loaded):`
            : `${unplaced.length} ${unplaced.length === 1 ? "club isn't" : "clubs aren't"} on the map yet (no map point):`}</Text>
          {shown.map((c) => (
            <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`Open ${c.name}, ${c.starts.length ? `free times from ${timeOf(c)}` : "no free times on this day"}`}
              onPress={() => openClub({ id: c.id, name: c.name } as MapClub, date, sport)} style={styles.unplacedRow} testID={`map-unplaced-${c.id}`}>
              <View style={[styles.dot, c.starts.length ? styles.pinFree : styles.pinNone]} />
              <Text style={{ flex: 1, color: color.cedar }}>{c.name}</Text>
              <Text variant="secondary">{c.starts.length ? `from ${timeOf(c)}` : "nothing free"}</Text>
            </Pressable>
          ))}
          {unplaced.length > UNPLACED_SHOWN ? (
            <Pressable accessibilityRole="button" onPress={() => setAll((v) => !v)} style={styles.unplacedRow} testID="map-unplaced-more">
              <Text style={{ color: color.cedar, textDecorationLine: "underline" }}>{all ? "Show fewer" : `Show all ${unplaced.length}`}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  pin: { minWidth: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, borderWidth: 2 },
  pinFree: { backgroundColor: color.cedar, borderColor: color.card },
  pinNone: { backgroundColor: color.card, borderColor: color.line },
  pinSelected: { transform: [{ scale: 1.2 }], borderColor: color.cedarDeep },   // selection is emerald (A+)
  pinText: { fontFamily: font.semibold, fontSize: 14, color: color.onDark },
  pinTextNone: { color: color.muted },
  credits: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingHorizontal: space.sm, paddingVertical: 2, backgroundColor: color.card },
  toolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: space.sm, paddingVertical: 6, backgroundColor: color.card, borderTopWidth: 1, borderColor: color.line },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12, flexShrink: 1 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  controls: { gap: 8, flexDirection: "row", marginLeft: "auto" },
  unplacedRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: TOUCH },
  ctrl: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: color.card, borderWidth: 1, borderColor: color.line, alignItems: "center", justifyContent: "center" },
  ctrlText: { fontFamily: font.semibold, fontSize: 22, color: color.cedar },
  card: { margin: space.sm, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: 14, gap: 8, ...elevation.card },
  cardHead: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginTop: -10, marginRight: -10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: TOUCH },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  freeText: { fontFamily: font.semibold, color: color.cedar },
  noneText: { fontFamily: font.regular, color: color.muted },
  cta: { minHeight: TOUCH, borderRadius: radius.pill, backgroundColor: color.cedar, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  ctaText: { fontFamily: font.semibold, fontSize: 16, color: color.onDark },
  notes: { paddingHorizontal: 20, paddingVertical: space.sm, gap: 4 },
});

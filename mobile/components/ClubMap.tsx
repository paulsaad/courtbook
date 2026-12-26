import { tr } from "../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions, type NativeSyntheticEvent } from "react-native";
import { Camera, Map, Marker, type CameraRef, type MapRef, type StyleSpecification, type ViewStateChangeEvent } from "@maplibre/maplibre-react-native";
import { hhmm } from "@shared/time";
import type { LatLng } from "@shared/places";
import { MapControls, MapCredits, MapPreview, MarkerBody, markerA11y, previewMax } from "./ClubMapParts";
import {
  MAP_MIN_VISIBLE, boundsToRegion, clusterClubs, selectionCluster, clampRegion, regionAround, regionNear,
  regionToBounds, samePoint, zoom, type Bounds, type Cluster, type MapClub, type MapRegion,
} from "../lib/clubMap";
import type { MapAvailability } from "../lib/mapAvailability";
import { diagnose, mapFailureDiagnostic } from "../lib/diagnostics";
import { MAP_BACKSTOP_MS, MAP_LOAD_TIMEOUT_MS, MAP_REPROBE_MS, initialHealth, probeBoxes, stepHealth, usefulCount, type MapFailure, type MapHealth, type MapHealthEvent } from "../lib/mapHealth";
import { loadPinnedStyle } from "../lib/mapStylePinned";
import { color } from "../lib/theme";

/**
 * The native Courts map (13 Dec: free implementation). MapLibre Native (MIT, no key, no telemetry) on iOS and Android,
 * vector tiles from OpenFreeMap's public instance (lib/mapStyle.ts): no billing account, no card, no usage charge.
 * What the tile server receives: requests for the tiles of the area on screen, from the phone's network address. The
 * app does NOT pass the player's position to the map: no user-location layer; the "you are here" dot is drawn by the
 * app from the rounded point Near me already holds in memory. When Near me centres the map, the area requested reveals
 * roughly where the player is; the permission text says so.
 *
 * Layout (12–13 Dec): toolbar above, map, credits directly under it, preview card below. Nothing is drawn over the map
 * except MapLibre's own (i) attribution button.
 */
export type ClubMapProps = {
  clubs: MapClub[]; origin: LatLng | null; date: string; sport: string | null; availability: Extract<MapAvailability, { ok: true }>;
  /** the map is not showing streets (style failed, tiles never drawn, or the provider stopped later): courts.tsx shows the list */
  onLoadError: (why: MapFailure) => void; height: number;
  /** the card opened or closed: how far below the top of the map area the card ends (dp), so the page can scroll to it */
  onReveal?: (bottom: number) => void;
  /** a finger is on the map itself (not the toolbar or the card): the page stops scrolling so the map gets the gesture */
  onMapTouch?: (on: boolean) => void;
};

export const CREDITS_H = 22;

export function ClubMap({ clubs, origin, date, sport, onLoadError, height, onReveal, onMapTouch }: ClubMapProps) {
  const { width, height: windowH } = useWindowDimensions();
  const start = useMemo<MapRegion>(() => clampRegion(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point))), []);   // eslint-disable-line react-hooks/exhaustive-deps
  const [region, setRegion] = useState<MapRegion>(start);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [toolbarH, setToolbarH] = useState(56);
  const [cardH, setCardH] = useState(0);
  const camera = useRef<CameraRef>(null);
  const mapH = Math.max(MAP_MIN_VISIBLE, height - toolbarH - CREDITS_H - (selected ? cardH : 0));
  const clusters = useMemo(() => clusterClubs(clubs, region, width, mapH), [clubs, region, width, mapH]);
  // the card follows the tapped clubs (not a grid key); none of them left (filters changed) closes it
  const current: Cluster | null = useMemo(() => selectionCluster(clubs, selected), [clubs, selected]);
  useEffect(() => { if (selected && !current) setSelected(null); }, [selected, current]);
  const go = (r: MapRegion) => { const c = clampRegion(r); setRegion(c); camera.current?.fitBounds(regionToBounds(c), { duration: 250 }); };

  // Review of #501 (M1): the map now opens before the clubs and their points have arrived (on Lebanon). When the first
  // club with a point arrives, the map frames the clubs ONCE, as it did when it opened after them — unless the person
  // has already moved or zoomed it, or Near me is on (then their place decides). With no point at all: Lebanon stays.
  const moved = useRef(false);
  const framed = useRef(clubs.length > 0);

  // Near me turned on (or a new approximate point) while the map is open recentres it; turned off, back to every club.
  const lastOrigin = useRef<LatLng | null>(origin);
  useEffect(() => {
    if (samePoint(lastOrigin.current, origin)) return;
    lastOrigin.current = origin;
    setSelected(null);
    go(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point)));
  }, [origin?.lat, origin?.lng]);   // eslint-disable-line react-hooks/exhaustive-deps

  // The selected marker stays in view once the map gets shorter for the card (the card is below, never over it).
  const currentKey = current?.key ?? null;
  useEffect(() => {
    if (!current) { onReveal?.(toolbarH + mapH + CREDITS_H); return; }
    go({ ...region, latitude: current.point.lat, longitude: current.point.lng });
    onReveal?.(toolbarH + mapH + CREDITS_H + cardH);
  }, [currentKey, cardH]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Health (lib/mapHealth.ts): ready only once features drawn from tiles are on screen, NOT when the style has loaded;
  // the timeout runs until then. After ready, an empty wide screen twice in a row = the provider stopped. Any failure
  // shows the list (courts.tsx). Probes run when MapLibre says the map is fully rendered, and every MAP_REPROBE_MS
  // while loading or after one empty screen.
  const mapRef = useRef<MapRef>(null);
  const health = useRef<MapHealth>(initialHealth);
  const live = useRef(true);
  const reprobe = useRef<ReturnType<typeof setTimeout> | null>(null);
  const regionRef = useRef(region); regionRef.current = region;
  const size = useRef({ w: width, h: mapH }); size.current = { w: width, h: mapH };
  const feed = (e: MapHealthEvent) => {
    if (!live.current) return;
    const before = health.current, after = stepHealth(before, e);
    health.current = after;
    if (after.phase === "failed" && before.phase !== "failed") { if (reprobe.current) clearTimeout(reprobe.current); diagnose(mapFailureDiagnostic(after.why)); onLoadError(after.why); return; }
    const again = after.phase === "loading" || (after.phase === "ready" && after.strikes > 0);
    if (again && !reprobe.current) reprobe.current = setTimeout(() => { reprobe.current = null; void probe(); }, MAP_REPROBE_MS);
  };
  // after a move, check the new area once its tiles have had time to arrive — whether or not a render event follows
  const probeSoon = () => { if (!reprobe.current && live.current) reprobe.current = setTimeout(() => { reprobe.current = null; void probe(); }, MAP_REPROBE_MS); };
  const probe = async () => {
    const m = mapRef.current;
    if (!m || !live.current || health.current.phase === "failed") return;
    try {
      const found = (await Promise.all(probeBoxes(size.current.w, size.current.h).map((b) => m.queryRenderedFeatures(b)))).flatMap((f) => f ?? []);
      feed({ type: "probe", features: found.length, useful: usefulCount(found as { properties?: Record<string, unknown> | null }[]), span: regionRef.current.latitudeDelta });
    } catch { feed({ type: "probeError" }); }
  };
  // the map's hosts, pinned (12 Dec, Main's privacy review): the style and its TileJSON are read and checked first;
  // MapLibre gets the checked style, with tile addresses written in. A refused or unreadable style → the List.
  const [style, setStyle] = useState<Record<string, unknown> | null>(null);
  // (second review) only once the map itself is drawn: the style can arrive after the clubs on a first open, and a
  // camera that does not exist yet cannot move (the region would then disagree with what is on screen)
  useEffect(() => {
    if (framed.current || clubs.length === 0 || !style || !camera.current) return;
    framed.current = true;
    if (moved.current || origin) return;
    go(regionAround(clubs.map((c) => c.point)));
  }, [clubs.length, style]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let on = true;
    loadPinnedStyle().then((s) => { if (on) setStyle(s); }, () => { if (on) feed({ type: "failEvent" }); });
    return () => { on = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    live.current = true;
    const t = setTimeout(() => feed({ type: "timeout" }), MAP_LOAD_TIMEOUT_MS);
    // backstop (12 Dec review): a check every 30 s while shown, not relying on MapLibre's render events
    const b = setInterval(() => { if (health.current.phase === "ready") void probe(); }, MAP_BACKSTOP_MS);
    return () => { live.current = false; clearTimeout(t); clearInterval(b); if (reprobe.current) clearTimeout(reprobe.current); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ minHeight: height }} testID="club-map">
      <MapControls onLayout={setToolbarH} onZoomIn={() => { moved.current = true; go(zoom(region, 0.5)); }} onZoomOut={() => { moved.current = true; go(zoom(region, 2)); }}
        onRecenter={() => go(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point)))}
        recenterLabel={origin ? "Back to my approximate location" : "Show every club on the map"} />
      <View style={{ height: mapH }} testID="club-map-view"
        onTouchStart={() => onMapTouch?.(true)} onTouchEnd={() => onMapTouch?.(false)} onTouchCancel={() => onMapTouch?.(false)}>
        {style && (
        <Map
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          mapStyle={style as unknown as StyleSpecification}
          onDidFinishLoadingStyle={() => { void probe(); }}
          onDidFinishRenderingMapFully={() => { void probe(); }}
          onDidFailLoadingMap={() => feed({ type: "failEvent" })}
          // the clusters are recomputed when the map settles, never per frame; nothing is requested from MatchSlot
          onRegionDidChange={(e: NativeSyntheticEvent<ViewStateChangeEvent>) => { if ((e.nativeEvent as { userInteraction?: boolean }).userInteraction) moved.current = true; setRegion(clampRegion(boundsToRegion(e.nativeEvent.bounds as Bounds))); probeSoon(); }}
          touchRotate={false}
          touchPitch={false}
          compass={false}
          logo={false}
          attribution
          accessibilityLabel={`Map of ${clubs.length} clubs. Clubs with free times are also in the list.`}
        >
          <Camera ref={camera} initialViewState={{ bounds: regionToBounds(start) }} minZoom={6} maxZoom={18} />
          {clusters.map((cl) => (
            <Marker key={cl.key} id={cl.key} lngLat={[cl.point.lng, cl.point.lat]} anchor="center"
              onPress={() => setSelected(cl.clubs.map((x) => x.id))}>
              <View accessible accessibilityRole="button" accessibilityLabel={markerA11y(cl, (iso) => hhmm(iso, cl.clubs[0].timezone))} testID={`map-marker-${cl.key}`}>
                <MarkerBody cluster={cl} selected={!!current && cl.clubs.some((x) => current.clubs.some((y) => y.id === x.id))} />
              </View>
            </Marker>
          ))}
          {origin ? (
            <Marker id="me" lngLat={[origin.lng, origin.lat]} anchor="center">
              <View style={s.me} accessible accessibilityLabel={tr("Your approximate location")} />
            </Marker>
          ) : null}
        </Map>
        )}
      </View>
      <MapCredits />
      {current ? <MapPreview cluster={current} date={date} sport={sport} maxHeight={previewMax(windowH)} onLayout={setCardH}
        onClose={() => setSelected(null)}
        onPick={(c) => { setSelected([c.id]); go({ latitude: c.point.lat, longitude: c.point.lng, latitudeDelta: Math.min(region.latitudeDelta, 0.02), longitudeDelta: Math.min(region.longitudeDelta, 0.02) }); }} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  me: { width: 16, height: 16, borderRadius: 8, backgroundColor: "#1A73E8", borderWidth: 3, borderColor: color.card },
});

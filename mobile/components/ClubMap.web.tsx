import { tr } from "../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { hhmm } from "@shared/time";
import type { LatLng } from "@shared/places";
import { Text } from "./Text";
import { MapControls, MapPreview, MarkerBody, markerA11y, previewMax } from "./ClubMapParts";
import { MAP_MIN_VISIBLE, clusterClubs, selectionCluster, clampRegion, regionAround, regionNear, samePoint, zoom, type Cluster, type MapRegion } from "../lib/clubMap";
import type { ClubMapProps } from "./ClubMap";
import { color } from "../lib/theme";

/**
 * WEB PREVIEW ONLY (e2e/screens): react-native-maps has no web version, and the review previews are rendered in
 * desktop Chrome. This draws the SAME toolbar, markers, clusters and preview card, in the same layout as the native
 * map (toolbar above, card below, nothing over the map), on a plain background at the markers' projected positions,
 * labelled "schematic". It is never shipped as a map: release bundles are native.
 */
export function ClubMap({ clubs, origin, date, sport, height, onReveal, onMapTouch }: ClubMapProps) {
  const { width, height: windowH } = useWindowDimensions();
  const [region, setRegion] = useState<MapRegion>(() => (origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point))));
  const [selected, setSelected] = useState<string[] | null>(null);
  const [toolbarH, setToolbarH] = useState(56), [cardH, setCardH] = useState(0);
  const mapH = Math.max(MAP_MIN_VISIBLE, height - toolbarH - (selected ? cardH : 0));
  const clusters = useMemo(() => clusterClubs(clubs, region, width, mapH), [clubs, region, width, mapH]);
  const current: Cluster | null = useMemo(() => selectionCluster(clubs, selected), [clubs, selected]);
  const go = (r: MapRegion) => setRegion(clampRegion(r));
  const lastOrigin = useRef<LatLng | null>(origin);
  useEffect(() => {
    if (samePoint(lastOrigin.current, origin)) return;
    lastOrigin.current = origin;
    setSelected(null);
    go(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point)));
  }, [origin?.lat, origin?.lng]);   // eslint-disable-line react-hooks/exhaustive-deps
  const currentKey = current?.key ?? null;
  useEffect(() => {
    if (!current) { onReveal?.(toolbarH + mapH); return; }
    go({ ...region, latitude: current.point.lat, longitude: current.point.lng });
    onReveal?.(toolbarH + mapH + cardH);
  }, [currentKey, cardH]);   // eslint-disable-line react-hooks/exhaustive-deps
  const x = (lng: number) => ((lng - (region.longitude - region.longitudeDelta / 2)) / region.longitudeDelta) * width;
  const y = (lat: number) => (((region.latitude + region.latitudeDelta / 2) - lat) / region.latitudeDelta) * mapH;
  return (
    <View style={{ minHeight: height }} testID="club-map">
      <MapControls onLayout={setToolbarH} onZoomIn={() => go(zoom(region, 0.5))} onZoomOut={() => go(zoom(region, 2))}
        onRecenter={() => go(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point)))}
        recenterLabel={origin ? "Back to my approximate location" : "Show every club on the map"} />
      <View style={[s.box, { height: mapH }]} testID="club-map-view"
        onTouchStart={() => onMapTouch?.(true)} onTouchEnd={() => onMapTouch?.(false)} onTouchCancel={() => onMapTouch?.(false)}>
        <Text variant="caption" style={s.label}>Schematic web preview: no streets or tiles are drawn</Text>
        {clusters.map((cl) => (
          <Pressable key={cl.key} accessibilityRole="button" accessibilityLabel={markerA11y(cl, (iso) => hhmm(iso, cl.clubs[0].timezone))}
            onPress={() => setSelected(cl.clubs.map((x) => x.id))} style={[s.marker, { left: x(cl.point.lng) - 17, top: y(cl.point.lat) - 17 }]} testID={`map-marker-${cl.key}`}>
            <MarkerBody cluster={cl} selected={!!current && cl.clubs.some((x) => current.clubs.some((y) => y.id === x.id))} />
          </Pressable>
        ))}
        {origin ? <View accessibilityLabel={tr("Your approximate location")} style={[s.me, { left: x(origin.lng) - 8, top: y(origin.lat) - 8 }]} /> : null}
      </View>
      {current ? <MapPreview cluster={current} date={date} sport={sport} maxHeight={previewMax(windowH)} onLayout={setCardH} onClose={() => setSelected(null)}
        onPick={(c) => { setSelected([c.id]); go({ latitude: c.point.lat, longitude: c.point.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 }); }} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: "#E9EFE7", overflow: "hidden", borderBottomWidth: 1, borderColor: color.line },
  label: { position: "absolute", left: 8, bottom: 6, color: color.muted },
  marker: { position: "absolute" },
  me: { position: "absolute", width: 16, height: 16, borderRadius: 8, backgroundColor: "#1A73E8", borderWidth: 3, borderColor: color.card },
});

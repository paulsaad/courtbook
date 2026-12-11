import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { hhmm } from "@shared/time";
import { Text } from "./Text";
import { MapControls, MapPreview, MarkerBody, markerA11y, previewMax } from "./ClubMapParts";
import { clusterClubs, clampRegion, regionAround, regionNear, zoom, type Cluster, type MapRegion } from "../lib/clubMap";
import type { ClubMapProps } from "./ClubMap";
import { color } from "../lib/theme";

/**
 * WEB PREVIEW ONLY (e2e/screens): react-native-maps has no web version, and the review previews are rendered in
 * desktop Chrome. This draws the SAME markers, clusters, controls and preview card on a plain background at their
 * projected positions, labelled "schematic". It is never shipped as a map: release bundles are native.
 */
export function ClubMap({ clubs, origin, date, sport, height }: ClubMapProps) {
  const { width } = useWindowDimensions();
  const [region, setRegion] = useState<MapRegion>(() => (origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point))));
  const [selected, setSelected] = useState<string | null>(null);
  const clusters = useMemo(() => clusterClubs(clubs, region, width, height), [clubs, region, width, height]);
  const current: Cluster | null = clusters.find((c) => c.key === selected || c.clubs.some((x) => x.id === selected)) ?? null;
  const x = (lng: number) => ((lng - (region.longitude - region.longitudeDelta / 2)) / region.longitudeDelta) * width;
  const y = (lat: number) => (((region.latitude + region.latitudeDelta / 2) - lat) / region.latitudeDelta) * height;
  const go = (r: MapRegion) => setRegion(clampRegion(r));
  return (
    <View style={[s.box, { height }]} testID="club-map">
      <Text variant="caption" style={s.label}>Schematic web preview: no streets or tiles are drawn</Text>
      {clusters.map((cl) => (
        <Pressable key={cl.key} accessibilityRole="button" accessibilityLabel={markerA11y(cl, (iso) => hhmm(iso, cl.clubs[0].timezone))}
          onPress={() => setSelected(cl.clubs.length > 1 ? cl.key : cl.clubs[0].id)} style={[s.marker, { left: x(cl.point.lng) - 17, top: y(cl.point.lat) - 17 }]} testID={`map-marker-${cl.key}`}>
          <MarkerBody cluster={cl} selected={current?.key === cl.key} />
        </Pressable>
      ))}
      {origin ? <View accessibilityLabel="Your approximate location" style={[s.me, { left: x(origin.lng) - 8, top: y(origin.lat) - 8 }]} /> : null}
      <MapControls onZoomIn={() => go(zoom(region, 0.5))} onZoomOut={() => go(zoom(region, 2))}
        onRecenter={() => go(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point)))}
        recenterLabel={origin ? "Back to my approximate location" : "Show every club on the map"} />
      {current ? <MapPreview cluster={current} date={date} sport={sport} maxHeight={previewMax(height)} onClose={() => setSelected(null)}
        onPick={(c) => { setSelected(c.id); go({ latitude: c.point.lat, longitude: c.point.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 }); }} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: "#E9EFE7", overflow: "hidden", borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.line },
  label: { position: "absolute", left: 8, bottom: 6, color: color.muted },
  marker: { position: "absolute" },
  me: { position: "absolute", width: 16, height: 16, borderRadius: 8, backgroundColor: "#1A73E8", borderWidth: 3, borderColor: color.card },
});

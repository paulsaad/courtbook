import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE, type Region } from "react-native-maps";
import { hhmm } from "@shared/time";
import type { LatLng } from "@shared/places";
import { MapControls, MapPreview, MarkerBody, markerA11y, previewMax } from "./ClubMapParts";
import { clusterClubs, clampRegion, regionAround, regionNear, zoom, type Cluster, type MapClub, type MapRegion } from "../lib/clubMap";
import type { MapAvailability } from "../lib/mapAvailability";
import { color } from "../lib/theme";

/**
 * WS1: the native Courts map. Apple Maps (MapKit) on iOS, Google Maps SDK on Android (only with a key; see
 * lib/mapAvailability.ts). What the providers receive (WS3, docs/native/MAP-090.md §3): the map's tile and label
 * requests for the area on screen, from the device's network address. The app does NOT pass the player's position to
 * the map: showsUserLocation is off; the "you are here" dot is drawn by the app from the rounded point Near me already
 * holds in memory. When Near me centres the map, the area requested reveals roughly where the player is.
 */
export type ClubMapProps = {
  clubs: MapClub[]; origin: LatLng | null; date: string; sport: string | null; availability: Extract<MapAvailability, { ok: true }>;
  onLoadError: () => void; height: number;
};

export function ClubMap({ clubs, origin, date, sport, availability, onLoadError, height }: ClubMapProps) {
  const { width } = useWindowDimensions();
  const start = useMemo<MapRegion>(() => (origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point))), []);   // eslint-disable-line react-hooks/exhaustive-deps
  const [region, setRegion] = useState<MapRegion>(start);
  const [selected, setSelected] = useState<string | null>(null);
  const ref = useRef<MapView>(null);
  const clusters = useMemo(() => clusterClubs(clubs, region, width, height), [clubs, region, width, height]);
  // a selection that no longer exists (filters changed, club gone) closes the card instead of showing old data
  const current: Cluster | null = clusters.find((c) => c.key === selected || c.clubs.some((x) => x.id === selected)) ?? null;
  useEffect(() => { if (selected && !current) setSelected(null); }, [selected, current]);
  const go = (r: MapRegion) => { const c = clampRegion(r); setRegion(c); ref.current?.animateToRegion(c as Region, 250); };
  const failed = useRef(false);
  const ready = useRef(false);
  useEffect(() => {
    // no map ready within 15 s (no network, provider down): the screen offers the list instead of an empty grey box
    const t = setTimeout(() => { if (!ready.current && !failed.current) { failed.current = true; onLoadError(); } }, 15_000);
    return () => clearTimeout(t);
  }, [onLoadError]);
  return (
    <View style={{ height }} testID="club-map">
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        provider={availability.provider === "google" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        initialRegion={start as Region}
        onMapReady={() => { ready.current = true; }}
        // the clusters are recomputed when the map settles, never per frame; nothing is requested from MatchSlot
        onRegionChangeComplete={(r) => setRegion(clampRegion(r))}
        showsUserLocation={false}
        showsMyLocationButton={false}
        showsPointsOfInterests={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        moveOnMarkerPress={false}
        mapPadding={{ top: 0, right: 0, bottom: current ? 190 : 0, left: 0 }}
        accessibilityLabel={`Map of ${clubs.length} clubs. The list shows the same clubs.`}
      >
        {clusters.map((cl) => (
          <Marker
            key={cl.key}
            coordinate={{ latitude: cl.point.lat, longitude: cl.point.lng }}
            tracksViewChanges={false}
            onPress={() => setSelected(cl.clubs.length > 1 ? cl.key : cl.clubs[0].id)}
            accessibilityLabel={markerA11y(cl, (iso) => hhmm(iso, cl.clubs[0].timezone))}
            testID={`map-marker-${cl.key}`}
          >
            <MarkerBody cluster={cl} selected={current?.key === cl.key} />
          </Marker>
        ))}
        {origin ? (
          <Marker coordinate={{ latitude: origin.lat, longitude: origin.lng }} tracksViewChanges={false} accessibilityLabel="Your approximate location" anchor={{ x: 0.5, y: 0.5 }}>
            <View style={s.me} />
          </Marker>
        ) : null}
      </MapView>
      <MapControls onZoomIn={() => go(zoom(region, 0.5))} onZoomOut={() => go(zoom(region, 2))}
        onRecenter={() => go(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point)))}
        recenterLabel={origin ? "Back to my approximate location" : "Show every club on the map"} />
      {current ? <MapPreview cluster={current} date={date} sport={sport} maxHeight={previewMax(height)} onClose={() => setSelected(null)}
        onPick={(c) => { setSelected(c.id); go({ latitude: c.point.lat, longitude: c.point.lng, latitudeDelta: Math.min(region.latitudeDelta, 0.02), longitudeDelta: Math.min(region.longitudeDelta, 0.02) }); }} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  me: { width: 16, height: 16, borderRadius: 8, backgroundColor: "#1A73E8", borderWidth: 3, borderColor: color.card },
});

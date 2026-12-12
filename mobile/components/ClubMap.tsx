import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE, type Region } from "react-native-maps";
import { hhmm } from "@shared/time";
import type { LatLng } from "@shared/places";
import { MapControls, MapPreview, MarkerBody, markerA11y, previewMax } from "./ClubMapParts";
import {
  MAP_LOAD_TIMEOUT_MS, MAP_MIN_VISIBLE, clusterClubs, selectionCluster, clampRegion, mapLoadedEvent, regionAround, regionNear, samePoint, zoom,
  type Cluster, type MapClub, type MapRegion,
} from "../lib/clubMap";
import type { MapAvailability } from "../lib/mapAvailability";
import { color } from "../lib/theme";

/**
 * WS1: the native Courts map. Apple Maps (MapKit) on iOS, Google Maps SDK on Android (only with a key; see
 * lib/mapAvailability.ts). What the providers receive (WS3, docs/native/MAP-090.md §3): the map's tile and label
 * requests for the area on screen, from the device's network address (and, on Android, the Maps SDK's own
 * collection). The app does NOT pass the player's position to the map: showsUserLocation is off; the "you are here"
 * dot is drawn by the app from the rounded point Near me already holds in memory. When Near me centres the map, the
 * area requested reveals roughly where the player is; the permission text says so.
 *
 * Layout (12 Dec): toolbar above, map, preview card below (ClubMapParts). Nothing is drawn over the map.
 */
export type ClubMapProps = {
  clubs: MapClub[]; origin: LatLng | null; date: string; sport: string | null; availability: Extract<MapAvailability, { ok: true }>;
  onLoadError: () => void; height: number;
  /** the card opened or closed: how far below the top of the map area the card ends (dp), so the page can scroll to it */
  onReveal?: (bottom: number) => void;
  /** a finger is on the map itself (not the toolbar or the card): the page stops scrolling so the map gets the gesture */
  onMapTouch?: (on: boolean) => void;
};

export function ClubMap({ clubs, origin, date, sport, availability, onLoadError, height, onReveal, onMapTouch }: ClubMapProps) {
  const { width, height: windowH } = useWindowDimensions();
  const start = useMemo<MapRegion>(() => (origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point))), []);   // eslint-disable-line react-hooks/exhaustive-deps
  const [region, setRegion] = useState<MapRegion>(start);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [toolbarH, setToolbarH] = useState(56);
  const [cardH, setCardH] = useState(0);
  const ref = useRef<MapView>(null);
  const mapH = Math.max(MAP_MIN_VISIBLE, height - toolbarH - (selected ? cardH : 0));
  const clusters = useMemo(() => clusterClubs(clubs, region, width, mapH), [clubs, region, width, mapH]);
  // a selection that no longer exists (filters changed, club gone) closes the card instead of showing old data
  const current: Cluster | null = useMemo(() => selectionCluster(clubs, selected), [clubs, selected]);
  useEffect(() => { if (selected && !current) setSelected(null); }, [selected, current]);
  const go = (r: MapRegion) => { const c = clampRegion(r); setRegion(c); ref.current?.animateToRegion(c as Region, 250); };

  // Item 2 (12 Dec): Near me turned on (or a new approximate point) while the map is open recentres it; turned off,
  // the map goes back to every club. The first point is already the starting region.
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
    if (!current) { onReveal?.(toolbarH + mapH); return; }
    go({ ...region, latitude: current.point.lat, longitude: current.point.lng });
    onReveal?.(toolbarH + mapH + cardH);
  }, [currentKey, cardH]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Item 3 (12 Dec): "ready" is not "loaded". On Android only onMapLoaded (every tile on screen drawn) counts; Google's
  // onMapReady fires offline too. Apple Maps has no tile event (lib/clubMap.ts mapLoadedEvent). Nothing loaded in
  // 15 s → the screen shows the list with a note instead of an empty grey box.
  const loaded = useRef(false), failed = useRef(false);
  const provider = availability.provider === "google" ? "google" : "apple";
  const loadedProp = { [mapLoadedEvent(provider)]: () => { loaded.current = true; } };
  useEffect(() => {
    const t = setTimeout(() => { if (!loaded.current && !failed.current) { failed.current = true; onLoadError(); } }, MAP_LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [onLoadError]);

  return (
    <View style={{ minHeight: height }} testID="club-map">
      <MapControls onLayout={setToolbarH} onZoomIn={() => go(zoom(region, 0.5))} onZoomOut={() => go(zoom(region, 2))}
        onRecenter={() => go(origin ? regionNear(origin) : regionAround(clubs.map((c) => c.point)))}
        recenterLabel={origin ? "Back to my approximate location" : "Show every club on the map"} />
      <View style={{ height: mapH }} testID="club-map-view"
        onTouchStart={() => onMapTouch?.(true)} onTouchEnd={() => onMapTouch?.(false)} onTouchCancel={() => onMapTouch?.(false)}>
        <MapView
          ref={ref}
          style={StyleSheet.absoluteFill}
          provider={provider === "google" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
          initialRegion={start as Region}
          {...loadedProp}
          // the clusters are recomputed when the map settles, never per frame; nothing is requested from MatchSlot
          onRegionChangeComplete={(r) => setRegion(clampRegion(r))}
          showsUserLocation={false}
          showsMyLocationButton={false}
          showsPointsOfInterests={false}
          toolbarEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          moveOnMarkerPress={false}
          accessibilityLabel={`Map of ${clubs.length} clubs. Clubs with free times are also in the list.`}
        >
          {clusters.map((cl) => (
            <Marker
              key={cl.key}
              coordinate={{ latitude: cl.point.lat, longitude: cl.point.lng }}
              tracksViewChanges={false}
              onPress={() => setSelected(cl.clubs.map((x) => x.id))}
              accessibilityLabel={markerA11y(cl, (iso) => hhmm(iso, cl.clubs[0].timezone))}
              testID={`map-marker-${cl.key}`}
            >
              <MarkerBody cluster={cl} selected={!!current && cl.clubs.some((x) => current.clubs.some((y) => y.id === x.id))} />
            </Marker>
          ))}
          {origin ? (
            <Marker coordinate={{ latitude: origin.lat, longitude: origin.lng }} tracksViewChanges={false} accessibilityLabel="Your approximate location" anchor={{ x: 0.5, y: 0.5 }}>
              <View style={s.me} />
            </Marker>
          ) : null}
        </MapView>
      </View>
      {current ? <MapPreview cluster={current} date={date} sport={sport} maxHeight={previewMax(windowH)} onLayout={setCardH}
        onClose={() => setSelected(null)}
        onPick={(c) => { setSelected([c.id]); go({ latitude: c.point.lat, longitude: c.point.lng, latitudeDelta: Math.min(region.latitudeDelta, 0.02), longitudeDelta: Math.min(region.longitudeDelta, 0.02) }); }} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  me: { width: 16, height: 16, borderRadius: 8, backgroundColor: "#1A73E8", borderWidth: 3, borderColor: color.card },
});

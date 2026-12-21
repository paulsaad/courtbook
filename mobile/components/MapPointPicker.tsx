import { tr } from "../lib/i18n";
import { useEffect, useState } from "react";
import { StyleSheet, View, type NativeSyntheticEvent } from "react-native";
import { Camera, Map, type StyleSpecification, type ViewStateChangeEvent } from "@maplibre/maplibre-react-native";
import { Text } from "./Text";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { MapErrorBoundary } from "./MapErrorBoundary";
import { loadPinnedStyle } from "../lib/mapStylePinned";
import { color, radius, space } from "../lib/theme";

export type Point = { lat: number; lng: number };
const LEBANON = { lat: 33.89, lng: 35.86 };
const inLebanon = (p: Point) => p.lat >= 33 && p.lat <= 35 && p.lng >= 35 && p.lng <= 37;

/**
 * Where the club is (registration): move the map until the pin in the middle is on the club, then "Use this point".
 * The same free map as Courts (pinned style, no paid service, no location permission). If the map can't load or
 * throws, the picker says so and the point stays optional: MatchSlot places it with the owner during the review.
 */
export function MapPointPicker({ value, onPick, onClose }: { value: Point | null; onPick: (p: Point) => void; onClose: () => void }) {
  const [style, setStyle] = useState<unknown | null>(null);
  const [failed, setFailed] = useState(false);
  const [center, setCenter] = useState<Point>(value ?? LEBANON);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    loadPinnedStyle().then((s) => { if (live) setStyle(s); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [retry]);
  if (failed) {
    return (
      <View style={s.box} testID="point-failed">
        <Text accessibilityRole="alert">The map couldn't load. The map point is optional: MatchSlot can place it with you during the review.</Text>
        <View style={s.row}>
          <Button label="Try the map again" variant="secondary" onPress={() => setRetry((n) => n + 1)} testID="point-retry" />
          <Button label="Close" variant="quiet" onPress={onClose} testID="point-close" />
        </View>
      </View>
    );
  }
  return (
    <View style={s.box} testID="point-picker">
      <Text variant="caption">Move the map until the pin is on your club.</Text>
      <View style={s.map}>
        {style ? (
          <MapErrorBoundary key={retry} onError={() => setFailed(true)}>
            <Map style={StyleSheet.absoluteFill} mapStyle={style as StyleSpecification} touchRotate={false} touchPitch={false} compass={false} logo={false} attribution
              accessibilityLabel={tr("Map for choosing your club's location")}
              onRegionDidChange={(e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
                const c = e.nativeEvent.center as unknown as [number, number] | undefined;
                if (c) setCenter({ lng: c[0], lat: c[1] });
              }}>
              <Camera initialViewState={{ center: [center.lng, center.lat], zoom: value ? 16 : 8 }} minZoom={6} maxZoom={19} />
            </Map>
          </MapErrorBoundary>
        ) : null}
        <View pointerEvents="none" style={s.pin}><Icon name="pin" color={color.cedar} size={36} /></View>
      </View>
      {!inLebanon(center) ? <Text variant="caption" style={{ color: color.danger }}>The point must be in Lebanon.</Text> : null}
      <View style={s.row}>
        <Button label="Use this point" disabled={!inLebanon(center)} onPress={() => onPick({ lat: Math.round(center.lat * 1e6) / 1e6, lng: Math.round(center.lng * 1e6) / 1e6 })} testID="point-use" />
        <Button label="Cancel" variant="quiet" onPress={onClose} testID="point-cancel" />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: color.card, borderWidth: 1, borderColor: color.line2 },
  map: { height: 280, borderRadius: radius.md, overflow: "hidden", backgroundColor: color.ground },
  pin: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", paddingBottom: 36 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
});

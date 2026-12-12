/**
 * Jest stand-in for @maplibre/maplibre-react-native (a native module that does not exist under Jest). It draws the map
 * and its markers as plain Views so screen tests can find and press markers, records every Map mount and camera
 * request (as regions, so tests read them the same way: WS4 proves panning sends no MatchSlot request), and calls
 * onDidFinishLoadingMap at once unless `__maps.loadedNever` (or the older name `readyNever`) is set, and
 * onDidFailLoadingMap at once when `__maps.failNow` is set (tiles unreachable).
 */
import { forwardRef, useEffect, useImperativeHandle, type ReactNode } from "react";
import { Pressable, View } from "react-native";

export const __maps = { mounts: 0, animations: [] as unknown[], readyNever: false, loadedNever: false, failNow: false, lastProps: null as Record<string, unknown> | null, cameraProps: null as Record<string, unknown> | null };
const toRegion = ([w, s, e, n]: number[]) => ({ latitude: (s + n) / 2, longitude: (w + e) / 2, latitudeDelta: Math.abs(n - s), longitudeDelta: Math.abs(e - w) });

interface MapProps { children?: ReactNode; testID?: string; accessibilityLabel?: string; [k: string]: unknown }
export function Map(props: MapProps) {
  useEffect(() => {
    __maps.mounts++;
    if (__maps.failNow) (props.onDidFailLoadingMap as (() => void) | undefined)?.();
    else if (!__maps.readyNever && !__maps.loadedNever) (props.onDidFinishLoadingMap as (() => void) | undefined)?.();
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  __maps.lastProps = props;
  return <View testID="rn-map" accessibilityLabel={props.accessibilityLabel as string | undefined}>{props.children as ReactNode}</View>;
}
export const Camera = forwardRef<unknown, Record<string, unknown>>(function Camera(props, ref) {
  __maps.cameraProps = props;
  useImperativeHandle(ref, () => ({
    fitBounds: (b: number[]) => { __maps.animations.push(toRegion(b)); },
    easeTo: (o: unknown) => { __maps.animations.push(o); }, flyTo: (o: unknown) => { __maps.animations.push(o); },
    jumpTo: (o: unknown) => { __maps.animations.push(o); }, zoomTo: (z: unknown) => { __maps.animations.push({ zoom: z }); },
  }));
  return null;
});
export function Marker({ children, onPress, id }: { children?: ReactNode; onPress?: () => void; id?: string }) {
  return <Pressable onPress={onPress} testID={`mlmarker-${id}`}>{children}</Pressable>;
}
export const ViewAnnotation = Marker;
export function GeoJSONSource() { return null; }
export function Layer() { return null; }

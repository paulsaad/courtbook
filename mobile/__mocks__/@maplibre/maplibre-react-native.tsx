/**
 * Jest stand-in for @maplibre/maplibre-react-native (a native module that does not exist under Jest). It draws the map
 * and its markers as plain Views so screen tests can find and press markers, records every Map mount and camera
 * request (as regions, so tests read them the same way: WS4 proves panning sends no MatchSlot request).
 * On mount: onDidFailLoadingMap when `__maps.failNow`; otherwise, unless `__maps.loadedNever` (older name `readyNever`),
 * onDidFinishLoadingStyle, onDidFinishLoadingMap and onDidFinishRenderingMapFully. The map ref's queryRenderedFeatures
 * answers `__maps.tileFeatures` features per sample box (0 = the style loaded but no tile was drawn) or rejects when
 * `__maps.queryFails`. `__maps.emit(name)` fires one of the map's callbacks later (a re-render, a failure).
 */
import { forwardRef, useEffect, useImperativeHandle, type ReactNode } from "react";
import { Pressable, View } from "react-native";

export const __maps = { throwOnRender: false, mounts: 0, animations: [] as unknown[], readyNever: false, loadedNever: false, failNow: false, tileFeatures: 3, featureClass: "primary", queryFails: false, queries: 0,
  emit: (name: string) => { (__maps.lastProps?.[name] as (() => void) | undefined)?.(); }, lastProps: null as Record<string, unknown> | null, cameraProps: null as Record<string, unknown> | null };
const toRegion = ([w, s, e, n]: number[]) => ({ latitude: (s + n) / 2, longitude: (w + e) / 2, latitudeDelta: Math.abs(n - s), longitudeDelta: Math.abs(e - w) });

interface MapProps { children?: ReactNode; testID?: string; accessibilityLabel?: string; [k: string]: unknown }
export const Map = forwardRef<unknown, MapProps>(function Map(props, ref) {
  // round 2 (WS6): the native view missing or failing to initialise throws at render, as React Native does
  if (__maps.throwOnRender) throw new Error("Invariant Violation: requireNativeComponent: 'MLRNMapView' was not found in the UIManager.");
  useImperativeHandle(ref, () => ({
    queryRenderedFeatures: async () => {
      __maps.queries++;
      if (__maps.queryFails) throw new Error("query failed");
      return Array.from({ length: __maps.tileFeatures }, (_, i) => ({ type: "Feature", id: i, properties: { class: __maps.featureClass }, geometry: null }));
    },
  }));
  useEffect(() => {
    __maps.mounts++;
    const call = (n: string) => (props[n] as (() => void) | undefined)?.();
    if (__maps.failNow) call("onDidFailLoadingMap");
    else if (!__maps.readyNever && !__maps.loadedNever) { call("onDidFinishLoadingStyle"); call("onDidFinishLoadingMap"); call("onDidFinishRenderingMapFully"); }
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  __maps.lastProps = props;
  return <View testID="rn-map" accessibilityLabel={props.accessibilityLabel as string | undefined}>{props.children as ReactNode}</View>;
});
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

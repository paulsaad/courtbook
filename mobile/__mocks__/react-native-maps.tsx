/**
 * Jest stand-in for react-native-maps (a native module that does not exist under Jest). It draws the map and its
 * markers as plain Views so screen tests can find and press markers, records every MapView mount and region request
 * (WS4: a test can prove that panning sends no MatchSlot request), and calls onMapReady at once unless
 * `__maps.readyNever` is set (WS3: provider failure), and onMapLoaded unless `__maps.loadedNever` is set too.
 */
import { forwardRef, useEffect, useImperativeHandle, type ReactNode } from "react";
import { Pressable, View } from "react-native";

export const __maps = { mounts: 0, animations: [] as unknown[], readyNever: false, loadedNever: false, lastProps: null as Record<string, unknown> | null };
interface MapProps { children?: ReactNode; onMapReady?: () => void; testID?: string; accessibilityLabel?: string; [k: string]: unknown }
const MapView = forwardRef<unknown, MapProps>(function MapView(props, ref) {
  useImperativeHandle(ref, () => ({ animateToRegion: (r: unknown) => { __maps.animations.push(r); } }));
  // onMapReady: the view exists (fires offline too); onMapLoaded: tiles drawn (Google only, 12 Dec item 3)
  useEffect(() => {
    __maps.mounts++;
    if (!__maps.readyNever) (props.onMapReady as (() => void) | undefined)?.();
    if (!__maps.readyNever && !__maps.loadedNever) (props.onMapLoaded as (() => void) | undefined)?.();
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  __maps.lastProps = props;
  return <View testID="rn-map" accessibilityLabel={props.accessibilityLabel as string | undefined}>{props.children as ReactNode}</View>;
});
export function Marker({ children, onPress, accessibilityLabel, testID }: { children?: ReactNode; onPress?: () => void; accessibilityLabel?: string; testID?: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} testID={testID}>{children}</Pressable>;
}
export const PROVIDER_GOOGLE = "google";
export const PROVIDER_DEFAULT = undefined;
export default MapView;

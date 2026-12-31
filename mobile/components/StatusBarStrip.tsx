import { Platform, View } from "react-native";
import { color } from "../lib/theme";

/**
 * Android draws the app behind the status bar (edge to edge). The tab pages have no header, so their content, when
 * scrolled, passed under the clock and the icons (A20, Profile; Bookings, Courts and Games share the pattern). An
 * opaque strip in the page colour, exactly the status bar's height, sits over the top of the tab pages: content scrolls
 * under it, never under the clock. `top` is the inset the screens are given (0 while the offline bar uses that edge).
 */
export function StatusBarStrip({ top, platform = Platform.OS }: { top: number; platform?: string }) {
  if (platform !== "android" || top <= 0) return null;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="status-bar-strip"
               style={{ position: "absolute", top: 0, left: 0, right: 0, height: top, backgroundColor: color.ground, zIndex: 10, elevation: 10 }} />;
}

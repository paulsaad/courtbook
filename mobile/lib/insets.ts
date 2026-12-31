import { createContext, useContext } from "react";
import { useSafeAreaInsets, type EdgeInsets } from "react-native-safe-area-context";

/**
 * Who handles the phone's edges (A17 acceptance, 2 Dec).
 *
 * The app draws edge to edge (Android target SDK 36), so the status bar and the navigation bar sit over the app's own
 * window. Until 2 Dec each screen decided its own bottom padding: some added the navigation bar's height, many did not,
 * and content (the wrong-code message on sign-in, "Report this game" for a removed player, My details, Activity, Help)
 * could sit under the bar even when fully scrolled. Now the root layout (app/_layout.tsx) does it once:
 *
 * - every stacked screen's container stops above the navigation bar (Stack contentStyle paddingBottom), so no screen
 *   draws under it, scrolled or not. The tabs are the exception: their tab bar pads itself.
 * - the offline bar and the test-mode strip sit in the layout (not over it) and use up the top or bottom edge; the
 *   screens underneath are told that edge is taken (SafeAreaInsetsContext), so headers are not pushed down twice.
 *
 * Screens therefore never add `insets.bottom` themselves (`navigationBarGuard.test.ts` fails if one does).
 * Bottom sheets are separate windows (Modal) that cover the bars: they use `useWindowInsets()`, the phone's real edges.
 */
export const WindowInsetsContext = createContext<EdgeInsets | null>(null);

/** The phone's real edges, for content in a separate window (a Modal bottom sheet). */
export function useWindowInsets(): EdgeInsets {
  const inner = useSafeAreaInsets();
  return useContext(WindowInsetsContext) ?? inner;
}

/** What the screens are told: an edge used up by a bar in the layout is 0 for them. */
export function screenInsets(window: EdgeInsets, bars: { offline: boolean; testStrip: boolean }): EdgeInsets {
  return { ...window, top: bars.offline ? 0 : window.top, bottom: bars.testStrip ? 0 : window.bottom };
}

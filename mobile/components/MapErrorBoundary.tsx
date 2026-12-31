import { Component, type ReactNode } from "react";
import { diagnose } from "../lib/diagnostics";

/**
 * Round 2 (16 Dec, F-R2-MAP-1): the native map has never yet been drawn on the installed phones. If anything in the map
 * throws while rendering or in its effects (ClubMap, MapLibre's JavaScript components, markers, controls), React would
 * take the whole Courts screen down — and with "Map" remembered, it would fail again every time Courts is opened. This
 * boundary catches errors from the map ONLY and hands them to the screen's existing fallback (the list, the map's note
 * and "Try the map again", which remounts it). It draws nothing itself. Errors outside the map are not touched. A native
 * crash (in the map's own native code) is not a JavaScript error and no boundary can catch it.
 * The catch is reported as a fixed diagnostic (review: otherwise crash reporting would no longer see it).
 */
export class MapErrorBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { diagnose("map_render_failed"); this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

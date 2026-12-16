import { Component, type ReactNode } from "react";

/**
 * Round 2 (16 Dec, F-R2-MAP-1): the native map has never yet been drawn on the installed phones. If creating it throws
 * (the native view missing or failing to initialise, or a MapLibre error while rendering), React would take the whole
 * Courts screen down — and with "Map" remembered, it would fail again every time Courts is opened. This boundary
 * catches an error from the map ONLY and hands it to the screen's existing fallback (the list, the map's note and
 * "Try the map again", which remounts it). It draws nothing itself. Errors outside the map are not touched.
 */
export class MapErrorBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

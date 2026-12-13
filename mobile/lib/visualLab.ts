import { Platform } from "react-native";
/**
 * VISUAL LAB ONLY (branch aux/090-visual-lab, never merged): which design direction the web render shows.
 * "" = the current app, "A" = refined existing, "B" = premium minimal. Native builds always get "".
 */
export const LAB: "" | "A" | "B" = (() => {
  if (Platform.OS !== "web") return "";
  try { const v = globalThis.localStorage?.getItem("visual-lab"); return v === "A" || v === "B" ? v : ""; } catch { return ""; }
})();

import { act } from "react";
import { createRoot } from "react-dom/client";
import { writeFileSync, mkdirSync } from "node:fs";
import { AppRegistry } from "react-native";
const F = (fam: string, file: string) => `@font-face{font-family:"${fam}";src:url("file://${process.cwd()}/assets/fonts/${file}.ttf")}`;
const FONTS = "<style>" + ["Inter_400Regular","Inter_500Medium","Inter_600SemiBold","Inter_700Bold","Archivo_800ExtraBold",
  "IBMPlexSansArabic_400Regular","IBMPlexSansArabic_500Medium","IBMPlexSansArabic_600SemiBold","IBMPlexSansArabic_700Bold"].map((f) => F(f, f)).join("") + "</style>";
/** Render a tree with react-native-web, wait for effects, write the page (with react-native-web's style sheet). */
export async function snapshot(name: string, el: React.ReactElement, wait = 50) {
  document.body.innerHTML = '<div id="root" style="display:flex;min-height:100vh;flex-direction:column"></div>';
  AppRegistry.registerComponent("preview", () => () => el);
  // @ts-expect-error web only
  const { element, getStyleElement } = AppRegistry.getApplication("preview", {});
  const root = createRoot(document.getElementById("root")!);
  await act(async () => { root.render(element); });
  await act(async () => { await new Promise((r) => setTimeout(r, wait)); });
  // UX_PRESS=<testID>[,<testID>]: press controls before the picture (e.g. open a filter sheet)
  for (const id of (process.env.UX_PRESS ?? "").split(",").filter(Boolean)) {
    await act(async () => { (document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null)?.click(); await new Promise((r) => setTimeout(r, wait)); });
  }
  // react-native-web inserts its rules through the CSSOM (insertRule), so the <style> text is empty: copy the rules
  const css = "<style>" + Array.from(document.styleSheets).flatMap((sh) => { try { return Array.from(sh.cssRules).map((r) => r.cssText); } catch { return []; } }).join("\n") + "</style>";
  const dir = process.env.UX_LANG === "ar" ? "rtl" : "ltr";
  const html = `<!doctype html><html dir="${dir}" lang="${process.env.UX_LANG ?? "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${css}
${FONTS}
<style>html,body{margin:0;height:100%;background:#F0F3F2} body{font-family:"IBM Plex Sans","IBM Plex Sans Arabic",system-ui,sans-serif}</style></head>
<body>${document.getElementById("root")!.outerHTML}</body></html>`;
  mkdirSync(process.env.UX_OUT ?? "/tmp/ux", { recursive: true });
  writeFileSync(`${process.env.UX_OUT ?? "/tmp/ux"}/${name}.html`, html);
  await act(async () => { root.unmount(); });
}

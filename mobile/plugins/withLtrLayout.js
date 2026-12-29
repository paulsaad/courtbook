// MatchSlot's interface is English only (Arabic interface: decision D8, a later release). Android mirrors a React Native
// app when the phone's language is right-to-left (Arabic): React Native's I18nUtil.isRTL is
//   applicationHasRtlSupport && (forceRTL || (allowRTL [default true] && device language is RTL)),
// and Expo's template declares android:supportsRtl="true". So on an Arabic-language phone the English screens were laid
// out right to left (tab bar reversed, back arrows on the right, English text right-aligned).
// Declaring android:supportsRtl="false" makes isRTL false from the very first launch, before any JavaScript runs: no
// restart, no dependency, no JavaScript. Arabic text itself (club names, player names, coach bios) is unaffected: each
// string is still shaped and ordered right to left by Android's text engine (bidi), inside a left-to-right layout.
// iOS needs nothing: it mirrors only apps that declare an RTL localization, and MatchSlot declares English only.
const { withAndroidManifest } = require("expo/config-plugins");

function setLtrOnly(manifest) {
  const app = manifest?.manifest?.application?.[0];
  if (!app) throw new Error("withLtrLayout: AndroidManifest has no <application>");
  app.$ = { ...(app.$ ?? {}), "android:supportsRtl": "false" };
  return manifest;
}

module.exports = function withLtrLayout(config) {
  return withAndroidManifest(config, (c) => { c.modResults = setLtrOnly(c.modResults); return c; });
};
module.exports.setLtrOnly = setLtrOnly;

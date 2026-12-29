/**
 * Arabic system language (13 Dec): the English app stays left to right. React Native's I18nUtil.isRTL is false whenever
 * the manifest declares android:supportsRtl="false" (applicationHasRtlSupport), from the first launch. Verified by an
 * Expo prebuild: with the plugin the generated manifest says "false"; without it, Expo's template says "true".
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require("../plugins/withLtrLayout");

const manifest = (attrs?: Record<string, string>) => ({ manifest: { application: [{ $: { "android:name": ".MainApplication", "android:supportsRtl": "true", ...(attrs ?? {}) } }] } });

describe("withLtrLayout", () => {
  it("sets android:supportsRtl to false and keeps every other application attribute", () => {
    const m = plugin.setLtrOnly(manifest({ "android:allowBackup": "false" }));
    expect(m.manifest.application[0].$).toEqual({ "android:name": ".MainApplication", "android:supportsRtl": "false", "android:allowBackup": "false" });
  });
  it("works when the attribute is absent", () => {
    const m = plugin.setLtrOnly({ manifest: { application: [{}] } });
    expect(m.manifest.application[0].$["android:supportsRtl"]).toBe("false");
  });
  it("refuses a manifest without <application> instead of silently doing nothing", () => {
    expect(() => plugin.setLtrOnly({ manifest: {} })).toThrow(/no <application>/);
  });
  it("is applied by the app's config (every variant: app.json is the base of app.config.ts)", () => {
    const plugins = JSON.parse(readFileSync(join(__dirname, "..", "app.json"), "utf8")).expo.plugins as unknown[];
    expect(plugins).toContain("./plugins/withLtrLayout");
  });
  it("adds no dependency and no JavaScript switch: nothing in the app calls I18nManager.forceRTL or allowRTL", () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain("expo-localization");
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []);
    const users = ["app", "lib", "components"].flatMap((d) => walk(join(__dirname, "..", d))).filter((f) => /I18nManager\.(forceRTL|allowRTL)/.test(readFileSync(f, "utf8")));
    expect(users).toEqual([]);
  });
  it("dates and numbers never follow the phone's language (an Arabic phone would get Arabic-Indic digits): every formatter names an English locale", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []);
    const bad: string[] = [];
    for (const f of ["app", "lib", "components", "shared"].flatMap((d) => walk(join(__dirname, "..", d)))) {
      readFileSync(f, "utf8").split("\n").forEach((l, i) => {
        if (/toLocale(Date|Time)?String\((\)|undefined)|Intl\.(DateTimeFormat|NumberFormat)\((\)|undefined)/.test(l) && !/resolvedOptions\(\)\.timeZone/.test(l)) bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

/**
 * Screen direction (lib/direction.ts). From staging builds 6/7 the manifest allows right to left (the Arabic interface,
 * Paul 21 Dec, can then come by update), and JavaScript keeps the English interface left to right: on an Arabic-language
 * phone the first start restarts once, never in a loop, and a failed restart still draws the app.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { directionStep, settleDirection, RETRY_MS, wantRtl, type DirectionDeps } from "../lib/direction";

const NOW = 1_800_000_000_000;
function deps(isRTL: boolean, stored: string | null = null) {
  const log: string[] = [];
  let attempt = stored;
  let rtl = isRTL;
  const d: DirectionDeps = {
    native: true,
    isRTL: () => rtl,
    setDirection: (v) => { log.push(`set ${v}`); rtl = v; },
    readAttempt: () => attempt,
    writeAttempt: (v) => { log.push(`write ${v === null ? "clear" : "attempt"}`); attempt = v; },
    restart: async () => { log.push("restart"); },
    now: () => NOW,
  };
  return { d, log, attempt: () => attempt };
}

describe("directionStep", () => {
  it("matching direction draws at once", () => {
    expect(directionStep({ isRTL: false, want: false, attempt: null, now: NOW })).toBe("ok");
    expect(directionStep({ isRTL: true, want: true, attempt: null, now: NOW })).toBe("ok");
  });
  it("a mismatch restarts once", () => {
    expect(directionStep({ isRTL: true, want: false, attempt: null, now: NOW })).toBe("restart");
  });
  it("a mismatch right after a restart for the same direction draws anyway (no loop)", () => {
    expect(directionStep({ isRTL: true, want: false, attempt: { want: false, at: NOW - 5_000 }, now: NOW })).toBe("draw-anyway");
  });
  it("an old attempt, or one for the other direction, or one dated in the future, allows a new restart", () => {
    expect(directionStep({ isRTL: true, want: false, attempt: { want: false, at: NOW - RETRY_MS }, now: NOW })).toBe("restart");
    expect(directionStep({ isRTL: true, want: false, attempt: { want: true, at: NOW - 5_000 }, now: NOW })).toBe("restart");
    expect(directionStep({ isRTL: true, want: false, attempt: { want: false, at: NOW + 5_000 }, now: NOW })).toBe("restart");
  });
});

describe("settleDirection", () => {
  it("English phone: nothing is set, nothing restarts, nothing is stored", () => {
    const { d, log } = deps(false);
    expect(settleDirection(false, d)).toEqual({ draw: true });
    expect(log).toEqual([]);
  });
  it("Arabic Android phone, first start: sets left to right, stores the attempt, restarts, keeps the splash", async () => {
    const { d, log } = deps(true);
    const r = settleDirection(false, d);
    expect(r.draw).toBe(false);
    await r.restarting;
    expect(log).toEqual(["write attempt", "set false", "restart"]);
  });
  it("after the restart worked: draws and clears the attempt", () => {
    const { d, log, attempt } = deps(false, JSON.stringify({ want: false, at: NOW - 1_000 }));
    expect(settleDirection(false, d)).toEqual({ draw: true });
    expect(log).toEqual(["write clear"]);
    expect(attempt()).toBeNull();
  });
  it("after a restart that did not change anything: draws, never restarts again", () => {
    const { d, log } = deps(true, JSON.stringify({ want: false, at: NOW - 1_000 }));
    expect(settleDirection(false, d)).toEqual({ draw: true });
    expect(log).toEqual([]);
  });
  it("a browser build (layout checks) never restarts, whatever the direction reads", () => {
    const { d, log } = deps(true);
    expect(settleDirection(false, { ...d, native: false })).toEqual({ draw: true });
    expect(log).toEqual([]);
  });
  it("an attempt that cannot be stored (storage failing) means no restart: a loop is impossible", () => {
    const { d, log } = deps(true);
    const r = settleDirection(false, { ...d, writeAttempt: (v) => { log.push(`write ${v === null ? "clear" : "attempt"} (lost)`); } });
    expect(r).toEqual({ draw: true });
    expect(log).toEqual(["write attempt (lost)"]);
  });
  it("a damaged stored attempt is ignored", () => {
    const { d } = deps(true, "{not json");
    expect(settleDirection(false, d).draw).toBe(false);
  });
  it("the Arabic release flips one function: right to left is then reached the same way", async () => {
    const { d, log } = deps(false);
    const r = settleDirection(true, d);
    await r.restarting;
    expect(log).toEqual(["write attempt", "set true", "restart"]);
  });
  it("until the Arabic release the interface is left to right", () => {
    expect(wantRtl()).toBe(false);
  });
});

const root = join(__dirname, "..");
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []);

describe("native configuration", () => {
  it("the manifest is no longer forced left to right (withLtrLayout removed), so an update can turn right to left on", () => {
    const plugins = JSON.parse(readFileSync(join(root, "app.json"), "utf8")).expo.plugins as unknown[];
    expect(JSON.stringify(plugins)).not.toContain("withLtrLayout");
    // expo-localization's own plugin would write a fixed RTL setting into the build; the module is linked without it
    expect(JSON.stringify(plugins)).not.toContain("expo-localization");
  });
  it("only lib/direction.ts touches I18nManager.forceRTL / allowRTL", () => {
    const users = ["app", "lib", "components"].flatMap((d) => walk(join(root, d)))
      .filter((f) => /I18nManager\.(forceRTL|allowRTL)/.test(readFileSync(f, "utf8")));
    expect(users.map((f) => f.slice(root.length + 1))).toEqual(["lib/direction.ts"]);
  });
  it("the root layout waits for the direction before drawing", () => {
    expect(readFileSync(join(root, "app", "_layout.tsx"), "utf8")).toMatch(/useDirectionReady\(\)[\s\S]*&& directionReady/);
  });
  it("dates and numbers never follow the phone's language (an Arabic phone would get Arabic-Indic digits): every formatter names an English locale", () => {
    const bad: string[] = [];
    for (const f of ["app", "lib", "components", "shared"].flatMap((d) => walk(join(root, d)))) {
      readFileSync(f, "utf8").split("\n").forEach((l, i) => {
        if (/toLocale(Date|Time)?String\((\)|undefined)|Intl\.(DateTimeFormat|NumberFormat)\((\)|undefined)/.test(l) && !/resolvedOptions\(\)\.timeZone/.test(l)) bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

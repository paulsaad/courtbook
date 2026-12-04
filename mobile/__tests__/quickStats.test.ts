/**
 * Club Info quick stats (Paul, 4 Dec: "fix the truncated opening hours and cancellation conditions; test
 * normal and enlarged text"). The row is kept only when no figure would shrink below 80 % or be cut.
 */
import { QUICK_STATS, quickStatsFitRow, textWidth, type QuickStat } from "../lib/quickStats";

const stats = (cancelH: number, label = "Free cancellation", hours = "08:00–23:00", play = "1–2 h"): QuickStat[] => [
  { value: hours, label: "Open daily", flex: 1.3 },
  { value: play, label: "Play window", flex: 1 },
  { value: `${cancelH} h before`, label, flex: 1 },
];

describe("glyph widths come from the app's fonts", () => {
  test.each([["08:00–23:00", 142.2], ["6 h before", 108.7], ["48 h before", 123.6]])("%s ≈ %d px in Inter Bold 22", (s, px) => {
    expect(Math.abs(textWidth(s, 22, "bold") - px)).toBeLessThan(2);
  });
  test("an unknown character counts as the widest glyph (never under-measured)", () => {
    expect(textWidth("Ж", 22, "bold")).toBeGreaterThanOrEqual(textWidth("W", 22, "bold"));
  });
});

describe("row or one row per stat, at normal and enlarged text", () => {
  // [window width, text scale, cancellation hours, expected: true = three columns]
  const cases: [number, number, number, boolean][] = [
    [393, 1, 6, true],    // iPhone 15, default: the approved row (figures at ≥ 80 %)
    [384, 1, 6, true],    // Galaxy A17, default
    [375, 1, 6, true],    // iPhone SE, default
    [360, 1, 6, false],   // small Android: "6 h before" would drop under 80 %
    [393, 1, 48, false],  // a 48 h rule: too wide for a third of the card
    [393, 1.1, 6, false], // one step up in text size
    [393, 1.2, 6, false], // was a row (switch was at 1.3) and iOS cut it to "6 h bef…"
    [393, 1.3, 6, false],
    [430, 1.6, 6, false], // the app's maximum text size
  ];
  test.each(cases)("%d pt at ×%d text, %d h rule → row %s", (w, scale, h, row) => {
    expect(quickStatsFitRow(stats(h), w, scale, w < 340)).toBe(row);
  });

  test("whenever the row is chosen, every figure fits at the floor scale (property over sizes)", () => {
    const k = QUICK_STATS;
    for (let w = 320; w <= 480; w += 4) for (const scale of [0.85, 1, 1.1, 1.2, 1.3, 1.6]) for (const h of [1, 6, 12, 24, 48]) {
      const narrow = w < 340; const s = stats(h);
      if (!quickStatsFitRow(s, w, scale, narrow)) continue;
      const inner = w - 2 * (narrow ? k.pagePadNarrow : k.pagePad) - 2 * k.cardPad - k.rules;
      for (const st of s) {
        const col = (inner * st.flex) / 3.3 - 2 * k.colPad;
        expect(textWidth(st.value, (narrow ? k.valueSizeNarrow : k.valueSize) * scale, "bold") * k.minScale).toBeLessThanOrEqual(col);
      }
    }
  });

  test("a browser build (floor 1, no shrinking) uses one row per stat whenever a figure is wider than its column", () => {
    expect(quickStatsFitRow(stats(6), 393, 1, false, 1)).toBe(false);
    expect(quickStatsFitRow(stats(6, "Free cancellation", "08:00–23:00", "1–2 h"), 480, 1, false, 1)).toBe(true);
  });

  test("labels: a word that can't fit its column forces one row per stat", () => {
    expect(quickStatsFitRow(stats(6, "Freecancellationwithoutanyspaces"), 393, 1, false)).toBe(false);
  });
});

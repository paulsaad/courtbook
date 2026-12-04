/**
 * Club Info quick stats: three figures side by side only when each one fits its column at 80 % of its
 * size or more; otherwise one row per figure (the layout large text already used).
 *
 * Why: the row used `numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}`. Below 75 % iOS cuts
 * the figure with "…" ("08:00–2…", "6 h bef…" at 375 pt, or at text sizes just under the old 1.3 switch),
 * Android shrinks it without a floor, and a browser never shrinks. Deciding the layout from the figures'
 * real widths removes the cut-off on every platform and keeps the approved row whenever it fits.
 *
 * Widths are the glyph advances of the app's own fonts (assets/fonts, measured once): Inter Bold at 22 px
 * for figures, Inter Regular at 13 px for labels, for printable ASCII plus the en dash; any other
 * character counts as the widest glyph. Kerning is ignored and covered by a 2 % margin (the per-glyph sum already runs about 1 px wide).
 */
const CHARS = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~–";
const BOLD_22 = [5.2,7.4,12.1,14.3,14.4,22.3,14.8,7.5,8.3,8.3,12.3,14.9,7.3,10.3,7.3,8.5,14.8,9.5,13.9,14.2,14.9,13.7,14.3,12.8,14.3,14.3,7.3,7.5,14.9,14.9,14.9,12.3,22.4,16.4,14.6,16.3,15.9,13.4,12.9,16.5,16.4,6.2,12.9,15.8,12.4,20.5,16.8,17.0,14.2,17.1,14.5,14.4,14.7,16.1,16.4,22.8,16.2,16.1,14.6,8.3,8.5,8.3,10.7,10.5,8.0,12.8,13.9,12.9,13.9,13.1,8.8,13.9,13.7,6.0,6.0,12.8,6.0,20.1,13.7,13.5,13.9,13.9,9.0,12.3,8.1,13.7,13.2,18.7,12.8,13.2,12.6,10.3,8.2,10.3,14.9,11.0];
const REGULAR_13 = [3.7,3.7,6.1,8.2,8.3,12.8,8.4,3.9,4.7,4.7,6.5,8.6,3.8,6.0,3.8,4.7,8.2,5.3,7.9,8.0,8.4,7.7,8.1,7.4,8.0,8.1,3.8,3.9,8.6,8.6,8.6,6.6,12.6,9.0,8.5,9.5,9.4,7.8,7.7,9.7,9.7,3.5,7.4,8.7,7.3,11.8,9.8,9.9,8.3,9.9,8.4,8.3,8.4,9.7,9.0,12.8,8.9,8.8,8.2,4.7,4.7,4.7,6.1,5.9,4.2,7.3,8.0,7.4,8.0,7.6,4.8,8.0,7.7,3.2,3.2,7.1,3.2,11.4,7.7,7.8,8.0,8.0,4.9,6.9,4.2,7.7,7.3,10.6,7.1,7.3,7.2,5.5,4.3,5.5,8.6,6.5];
const WIDEST = { bold: Math.max(...BOLD_22), regular: Math.max(...REGULAR_13) };

/** Width in px of `s` in Inter Bold (figures) or Inter Regular (labels) at `size`. */
export function textWidth(s: string, size: number, weight: "bold" | "regular"): number {
  const table = weight === "bold" ? BOLD_22 : REGULAR_13;
  const base = weight === "bold" ? 22 : 13;
  let w = 0;
  for (const ch of s) { const i = CHARS.indexOf(ch); w += i >= 0 ? table[i] : WIDEST[weight]; }
  return (w * size) / base;
}

export type QuickStat = { value: string; label: string; flex: number };

/** Layout constants, mirrored from ClubInfoView's styles (wrap, stats, stat). */
export const QUICK_STATS = {
  pagePad: 16, pagePadNarrow: 12, cardPad: 8, colPad: 4, rules: 2,
  valueSize: 22, valueSizeNarrow: 18, labelSize: 13, labelLines: 2,
  minScale: 0.8, margin: 1.02,
} as const;

/**
 * `floor`: the smallest scale the platform may shrink a figure to (a browser never shrinks: pass 1).
 * True when every figure fits its column at `floor` or more of its size and every label fits its two
 * lines, at this window width and text size. Pure: tested in __tests__/quickStats.test.ts.
 */
export function quickStatsFitRow(stats: QuickStat[], width: number, fontScale: number, narrow: boolean, floor: number = QUICK_STATS.minScale): boolean {
  const k = QUICK_STATS;
  const inner = width - 2 * (narrow ? k.pagePadNarrow : k.pagePad) - 2 * k.cardPad - k.rules;
  const total = stats.reduce((s, x) => s + x.flex, 0);
  return stats.every((st) => {
    const col = (inner * st.flex) / total - 2 * k.colPad;
    const valueNeed = textWidth(st.value, (narrow ? k.valueSizeNarrow : k.valueSize) * fontScale, "bold") * k.margin;
    if (valueNeed * floor > col) return false;
    const labelSize = k.labelSize * fontScale;
    const words = st.label.split(/\s+/);
    if (words.some((w) => textWidth(w, labelSize, "regular") * k.margin > col)) return false;
    // Greedy line fill, as the text engine wraps at spaces.
    let lines = 1, used = 0;
    for (const w of words) {
      const ww = textWidth(w, labelSize, "regular") * k.margin;
      const add = used === 0 ? ww : textWidth(" ", labelSize, "regular") + ww;
      if (used + add <= col) used += add; else { lines += 1; used = ww; }
    }
    return lines <= k.labelLines;
  });
}

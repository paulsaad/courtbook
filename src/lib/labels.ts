/**
 * Words for the database's codes on player screens: "padel" → "Padel", "beginner" → "Beginner",
 * "table_tennis" → "Table tennis". Sport and level codes are lower-case words joined by "_", so this is their
 * display name — the same rule as the app's sportName (and the sports-catalogue draft #66). Empty stays empty.
 */
export function codeLabel(code: string | null | undefined): string {
  if (!code) return "";
  if (code === "other") return "Other";
  const words = code.replace(/_/g, " ");
  return words[0].toUpperCase() + words.slice(1);
}

/**
 * A sport's name on any screen: the catalogue's English name when known (so an admin's rename shows everywhere), else
 * the code's own words ("table_tennis" → "Table tennis"). Never the bare code, so a deactivated sport — missing from
 * active-only lists — still reads properly on existing bookings, games, courts and levels.
 */
export function sportLabel(code: string | null | undefined, name?: string | null): string {
  return name?.trim() || codeLabel(code);
}

/** "padel, tennis" with the catalogue's names → "Padel, Tennis". */
export function sportList(codes: readonly string[] | null | undefined, names?: ReadonlyMap<string, string> | null): string {
  return (codes ?? []).map((c) => sportLabel(c, names?.get(c))).join(", ");
}

/**
 * A sport list in display order: alphabetical by name, with "Other" always last (Paul, 29 Nov: it read oddly between
 * Football and Padel). Rows without a name sort by their code's label. Returns a new array.
 */
export function sportsInOrder<T extends { code: string; name_en?: string | null }>(rows: readonly T[] | null | undefined): T[] {
  const name = (r: T) => r.name_en?.trim() || codeLabel(r.code);
  return [...(rows ?? [])].sort((a, b) =>
    a.code === "other" ? (b.code === "other" ? 0 : 1)
      : b.code === "other" ? -1
        : name(a).localeCompare(name(b), "en", { sensitivity: "base" }));
}

/** "padel, tennis" → "Padel, Tennis". */
export function codeList(codes: readonly string[] | null | undefined): string {
  return (codes ?? []).map(codeLabel).join(", ");
}

/** Home's heading over the next item: a court booking is a booking, a match is a game. */
export function nextHeading(kind: string): string {
  return kind === "booking" ? "Your next booking" : "Your next game";
}

/** The length a new booking selection starts with: 1 h where the club's lengths include it, else the shortest (Paul, 26 Nov). */
export function defaultLength(lengths: readonly number[], fallback: number): number {
  return lengths.includes(60) ? 60 : lengths[0] ?? fallback;
}

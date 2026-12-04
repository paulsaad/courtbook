/**
 * The database's notice sentences say "match"; the website and the app say "game" (Paul, 4 Dec: game, never match, in
 * customer-facing text; no database change for terminology). Only the fixed phrases are reworded, never a name a person
 * typed. The same rule as the app (#234, mobile/lib/activity.ts).
 */
export function noticeText(n: { kind?: string | null; body: string }): string {
  if (n.kind === "booking_cancelled_platform") return n.body;
  return n.body.replace(/\b(your|this) match\b/g, "$1 game").replace(/^Match cancelled\b/, "Game cancelled");
}

/** A game's title as the database stores it ("Padel match"): shown as "Padel game". Only the fixed word. */
export function gameTitle(title: string | null | undefined): string | null {
  return title ? title.replace(/\bmatch\b/g, "game").replace(/\bMatch\b/g, "Game") : null;
}

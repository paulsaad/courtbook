/**
 * Fixed diagnostics for support, without importing the crash SDK into screens (#196 review, 3 Dec). lib/crash.ts
 * registers the reporter when crash reporting starts; until then (and in tests, and builds without reporting) a
 * diagnostic is dropped. Only the fixed kinds below exist: nothing from the person or the request is passed.
 */
export type Diagnostic = "google_return_no_code" | "google_return_wrong_place"
  /** WS1 (8 Dec): the server's payment status said "awaiting payment" while its latest attempt had succeeded (W3, Main's
   *  two-read status). The app shows Check, never Pay; this makes the server inconsistency visible instead of hidden. */
  | "payment_status_contradiction"
  /** Round 2 (16 Dec, F-R2-MAP-1 review): the map threw while drawing and the list was shown instead. Fixed text only
   *  (the error itself is not sent): the one field signal that the map fails on a phone. */
  | "map_render_failed"
  /** c6 S8 (23 Dec): a photo upload got no HTTP answer, or a 200 that is not the route's JSON. Fixed text only: no URL,
   *  token, file or error text. The one field signal for "We're not sure your photo was saved". */
  | "photo_upload_no_answer" | "photo_upload_unreadable"
  /** D6 (Paul, 26 Dec, approved): the map did not show streets and the list was shown. One event per failure with only
   *  the category (lib/mapHealth.ts MapFailure) and the app version: never coordinates, area, tile or style addresses,
   *  a search, user or device identifiers, or the error text. lib/crash.ts sends these with nothing else attached. */
  | "map_failed_style" | "map_failed_timeout" | "map_failed_stopped";
/** The map failure category → its diagnostic (the category is the only thing that leaves the phone). */
export function mapFailureDiagnostic(why: "style" | "timeout" | "stopped"): Diagnostic {
  return why === "style" ? "map_failed_style" : why === "timeout" ? "map_failed_timeout" : "map_failed_stopped";
}
let reporter: ((d: Diagnostic) => void) | null = null;
export function setDiagnosticReporter(fn: ((d: Diagnostic) => void) | null) { reporter = fn; }
export function diagnose(d: Diagnostic) { try { reporter?.(d); } catch { /* never let reporting break the screen */ } }

/** Main's review (26 Dec, A9): at most this many map failure events per app run; the count lives in memory only. */
export const MAP_REPORTS_PER_RUN = 3;
let mapReports = 0;
/** One map failure: sent while fewer than three were sent in this run and crash reporting is on (otherwise nothing). */
export function reportMapFailure(why: "style" | "timeout" | "stopped"): boolean {
  if (!reporter || mapReports >= MAP_REPORTS_PER_RUN) return false;
  mapReports += 1;
  diagnose(mapFailureDiagnostic(why));
  return true;
}
/** Tests only: a new app run. */
export function resetMapReportsForTest() { mapReports = 0; }

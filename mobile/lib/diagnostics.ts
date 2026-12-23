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
  | "photo_upload_no_answer" | "photo_upload_unreadable";
let reporter: ((d: Diagnostic) => void) | null = null;
export function setDiagnosticReporter(fn: ((d: Diagnostic) => void) | null) { reporter = fn; }
export function diagnose(d: Diagnostic) { try { reporter?.(d); } catch { /* never let reporting break the screen */ } }

/**
 * Fixed diagnostics for support, without importing the crash SDK into screens (#196 review, 3 Dec). lib/crash.ts
 * registers the reporter when crash reporting starts; until then (and in tests, and builds without reporting) a
 * diagnostic is dropped. Only the fixed kinds below exist: nothing from the person or the request is passed.
 */
export type Diagnostic = "google_return_no_code" | "google_return_wrong_place";
let reporter: ((d: Diagnostic) => void) | null = null;
export function setDiagnosticReporter(fn: ((d: Diagnostic) => void) | null) { reporter = fn; }
export function diagnose(d: Diagnostic) { try { reporter?.(d); } catch { /* never let reporting break the screen */ } }

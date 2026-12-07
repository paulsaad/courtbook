/** PostgREST's answer for a function that is not in the database (before 0074, or after a rollback). Pure: no app
 *  imports, so the app's server-answer parsers can run in node against a local database (mobile/e2e/db). */
export function isMissingFunction(error: unknown): boolean {
  const e = (error ?? {}) as { code?: unknown; message?: unknown; status?: unknown };
  return e.code === "PGRST202" || e.code === "42883" || (typeof e.message === "string" && /could not find the function/i.test(e.message));
}

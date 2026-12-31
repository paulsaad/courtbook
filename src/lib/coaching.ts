/** 0159 coaching: shared labels and pure helpers (website). The database decides everything; these only format. */
export type CoachAppStatus = "submitted" | "changes_requested" | "approved" | "rejected" | "withdrawn";
export const COACH_STATUS_LABEL: Record<CoachAppStatus, string> = {
  submitted: "In review", changes_requested: "Changes requested", approved: "Approved", rejected: "Not approved", withdrawn: "Withdrawn",
};
export const LEVELS = [
  { value: "beginner", label: "Beginner" }, { value: "intermediate", label: "Intermediate" }, { value: "advanced", label: "Advanced" },
] as const;
export const PAY_METHODS = [
  { value: "cash", label: "Cash" }, { value: "transfer", label: "Transfer" }, { value: "other", label: "Other" },
] as const;
export const TZ = "Asia/Beirut";

/** "[a,b)" from PostgREST → start and end. Both ends are timestamps with time zone. */
export function parseRange(r: string): { start: Date; end: Date } {
  const m = /^[[(]"?([^",]+)"?,"?([^",)\]]+)"?[)\]]$/.exec(r.trim());
  if (!m) throw new Error(`not a range: ${r}`);
  return { start: new Date(m[1].replace(" ", "T").replace(/\+00$/, "Z")), end: new Date(m[2].replace(" ", "T").replace(/\+00$/, "Z")) };
}
export function fmtDay(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ });
}
export function fmtTime(d: Date): string {
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });
}
/** The Beirut calendar date of an instant, YYYY-MM-DD. */
export function beirutDate(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}
/** A wall-clock date and time in Beirut ("2026-12-20", "16:30") → the instant (handles the clocks' change). */
export function beirutInstant(date: string, time: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const shown = new Date(guess.toLocaleString("en-US", { timeZone: TZ }));
  const utcShown = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (shown.getTime() - utcShown.getTime()));
}
export const usd = (n: number | string) => `$${Number(n).toFixed(Number(n) % 1 === 0 ? 0 : 2)}`;
/** A participant's state in words: paid, part paid, unpaid. */
export function paidLabel(price: number, paid: number): string {
  if (paid >= price) return "Paid";
  if (paid > 0) return `Part paid (${usd(paid)} of ${usd(price)})`;
  return "Unpaid";
}

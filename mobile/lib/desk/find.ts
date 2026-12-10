// Find on every date (club_find_bookings, draft 0142, paged in 0143): pure helpers, shared by the screen and tests.
/** Main's findSearchable (src/lib/club/findQuery.ts), the database's own rule for club_find_bookings: only digits and
 *  phone punctuation → a phone, 3+ digits; otherwise a name, 2+ characters. Mirrored so a short search is not sent. */
export function findSearchable(text: string): boolean {
  const q = text.trim();
  const digits = q.replace(/\D/g, "").length;
  if (/^[0-9 +().-]*$/.test(q)) return digits >= 3;
  return q.length >= 2 || digits >= 3;
}
export const FIND_PAGE = 30;
/** "31–60 of 74": the server's total, never a silent cap. */
export function pageLabel(offset: number, shown: number, total: number): string {
  return total === 0 ? "No match" : `${offset + 1}–${offset + shown} of ${total}`;
}

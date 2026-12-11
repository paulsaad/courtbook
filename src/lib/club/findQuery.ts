/**
 * R1 (0.9.0): whether a Find text is long enough to search every date. The same rule as the database
 * (club_find_bookings, draft 0142): only digits and phone punctuation → a phone, 3+ digits; otherwise a name,
 * 2+ characters.
 */
export function findSearchable(text: string): boolean {
  const q = text.trim();
  const digits = q.replace(/\D/g, "").length;
  if (/^[0-9 +().-]*$/.test(q)) return digits >= 3;
  return q.length >= 2 || digits >= 3;
}

import { looksLikePhone, phoneQuery } from "./phone";

/**
 * R1 (0.9.0): whether a Find text is long enough to search every date. The same rule as the database
 * (club_find_bookings, draft 0151): only digits (any script) and phone punctuation → a phone, 3+ digits that matter
 * (after +961 / 00961 / the leading 0); otherwise a name, 2+ characters.
 */
export function findSearchable(text: string): boolean {
  const q = text.trim();
  const digits = phoneQuery(q).length;
  if (looksLikePhone(q)) return digits >= 3;
  return q.length >= 2 || digits >= 3;
}

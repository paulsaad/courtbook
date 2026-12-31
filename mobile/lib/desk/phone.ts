/**
 * Phone numbers the way the desk writes them (Main's draft 0151 phone_digits / phone_query, and the website's
 * src/lib/club/phone.ts). One rule on every side; checked against the shared vectors
 * (supabase/tests/club090/phone_vectors.json, copied to __tests__/fixtures and compared when both exist).
 *  - Arabic-Indic (٠–٩) and Eastern Arabic-Indic (۰–۹) digits count as 0–9; other non-digits are dropped;
 *  - a stored number loses a leading 00, then 961 when a full local number (7–8 digits) follows, then the trunk 0;
 *  - TYPED text may be only the start of a number: with its code ("+961 31", "0096131") the code goes even if short.
 * Used only to decide whether a search is long enough to send; the server does the matching.
 */
const ARABIC = "٠١٢٣٤٥٦٧٨٩", PERSIAN = "۰۱۲۳۴۵۶۷۸۹";

export function asciiDigits(text: string): string {
  let out = "";
  for (const ch of text) {
    const a = ARABIC.indexOf(ch), p = PERSIAN.indexOf(ch);
    if (a >= 0) out += String(a); else if (p >= 0) out += String(p); else if (ch >= "0" && ch <= "9") out += ch;
  }
  return out;
}
export function phoneDigits(text: string): string {
  return asciiDigits(text).replace(/^00/, "").replace(/^961([0-9]{7,8})$/, "$1").replace(/^0/, "");
}
export function phoneQuery(text: string): string {
  const d = asciiDigits(text);
  if (/^00961/.test(d)) return d.slice(5).replace(/^0/, "");
  if (/^\s*\+/.test(text) && /^961/.test(d)) return d.slice(3).replace(/^0/, "");
  return phoneDigits(text);
}
/** Only digits (three scripts) and phone punctuation: a phone number, not a name. */
export function looksLikePhone(text: string): boolean {
  return /^[0-9٠-٩۰-۹ +().-]*$/.test(text.trim());
}

/** Does the stored number match what was typed? Main's phone_matches (draft 0151, revised 11 Dec): the typed digits that
 *  matter (3 or more) must be the START of the stored digits; matching anywhere inside let "03 123 456" find a foreign
 *  number containing 3123456. */
export function phoneMatches(stored: string | null | undefined, typed: string): boolean {
  const q = phoneQuery(typed);
  return q.length >= 3 && phoneDigits(stored ?? "").startsWith(q);
}

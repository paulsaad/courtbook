/**
 * WS4 (0.9.0): phone numbers the way the desk writes them. The SAME rules as the database (draft 0151,
 * phone_digits and phone_query); supabase/tests/club090/phone_vectors.json is checked on both sides.
 *  - Arabic-Indic (٠–٩) and Eastern Arabic-Indic (۰–۹) digits count as 0–9; everything else that is not a digit is dropped;
 *  - a stored number loses a leading 00, then the Lebanese code 961 when a full local number (7–8 digits) follows,
 *    then the trunk 0: "+961 3 123 456", "03-123-456" and "٠٣ ١٢٣ ٤٥٦" are all 3123456;
 *  - what is TYPED in a search box may be only the start of a number: typed with its code ("+961 31", "0096131")
 *    the code goes even though the rest is short;
 *  - a stored number matches when the typed digits are the START of its digits (3 or more): matching anywhere inside
 *    let "03 123 456" find "+1 312 345 6789" (campaign III, WS4).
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

/** Only digits (any of the three scripts) and phone punctuation: the text is a phone number, not a name. */
export function looksLikePhone(text: string): boolean {
  return /^[0-9٠-٩۰-۹ +().-]*$/.test(text.trim());
}

/** Does the stored number match what was typed? Same rule as the database's phone_matches. */
export function phoneMatches(stored: string | null | undefined, typed: string): boolean {
  const q = phoneQuery(typed);
  return q.length >= 3 && phoneDigits(stored ?? "").startsWith(q);
}

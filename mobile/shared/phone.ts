/**
 * Normalise a phone number to E.164 digits for wa.me links. Lebanese local numbers
 * ("03 123 456", "70 123 456", "01 234 567") become +961…; international input
 * ("+961 3 123 456", "0049 7633 50623") is kept as given, except a Lebanese trunk 0 after +961, which is dropped.
 * Returns null when invalid.
 */
export function normalizePhone(raw: string): string | null {
  // Arabic-Indic (٠-٩) and Eastern Arabic-Indic (۰-۹) digits, as an Arabic keyboard or a pasted contact gives them, are
  // the same digits (Lebanese pilot, 7 Dec): read as 0-9, so "٠٣ ١٢٣ ٤٥٦" is 03 123 456. Nothing else changes.
  const s = toAsciiDigits(raw).trim().replace(/[\s().-]/g, "");
  if (!s) return null;
  let digits: string;
  if (s.startsWith("+")) digits = s.slice(1);
  else if (s.startsWith("00")) digits = s.slice(2);
  else if (s.startsWith("961")) digits = s;
  else if (/^0\d{7}$/.test(s)) digits = "961" + s.slice(1);          // Lebanese local: 0X XXX XXX (mobile or landline)
  else if (/^0\d{8}$/.test(s)) digits = "961" + s.slice(1);          // some 9-digit local formats
  else if (/^[378]\d{7}$/.test(s)) digits = "961" + s;               // mobile without the leading 0: 70 123 456, 81 …, 3x …
  else if (/^3\d{6}$/.test(s)) digits = "961" + s;                   // 3 123 456 (03 without the 0)
  else return null;
  // H12: a Lebanese trunk 0 kept after the country code ("+961 03 123 456", "00961 70 …", "961 01 …") is not part of
  // the number: drop it. Only for +961 — in some countries (Italy) a leading 0 after the code is part of the number.
  if (/^9610\d{7,8}$/.test(digits)) digits = "961" + digits.slice(4);
  if (!/^\d{8,15}$/.test(digits)) return null;
  return "+" + digits;
}

/** ٠-٩ (U+0660–0669) and ۰-۹ (U+06F0–06F9) → 0-9. */
export function toAsciiDigits(s: string): string {
  return s.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (c) => String((c.charCodeAt(0) & 0xf) % 10));
}

export function waNumber(e164: string): string {
  return e164.replace(/[^\d]/g, "");
}

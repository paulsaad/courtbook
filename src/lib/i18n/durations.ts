/**
 * Paul, 28 Dec (after the iPhone C2 check): durations in words, as Arabic says them — ساعة، ساعة ونصف، ساعتان،
 * ساعتان ونصف، 3 ساعات… (replaces "1 س 30"). The app's function (mobile/lib/courts.ts arabicDuration, Aux aux-130
 * c706521a), word for word: the website draws "1 h 30" and the translator turns it into these words, so both read alike.
 * Numbers agree with what they count: 1 and 2 are the singular and dual words, 3–10 take the plural, 11 and above the
 * singular. Minutes the same way (15 دقيقة، 10 دقائق). The page's number agreement (numbers.ts) then runs as on any text.
 */
export function arabicDuration(m: number): string {
  const h = Math.floor(m / 60), r = m % 60;
  const count = (n: number, one: string, two: string, few: string) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${one}`);
  const hours = h === 0 ? "" : count(h, "ساعة", "ساعتان", "ساعات");
  if (r === 0) return hours || "0 دقيقة";
  if (r === 30 && h > 0) return `${hours} ونصف`;
  const minutes = count(r, "دقيقة", "دقيقتان", "دقائق");
  return h === 0 ? minutes : `${hours} و${minutes}`;
}

/** A duration as the website writes it: "1 h", "1 h 30", "1 h 30 min" (fmtDur in PlayerGrid, club info, DayCalendar). */
export const DURATION_SOURCE = String.raw`(\d+) h(?: (\d+)(?: min)?)?(?![A-Za-z])`;
export const durationWords = (h: string, m?: string) => arabicDuration(Number(h) * 60 + (m ? Number(m) : 0));

import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { FACILITIES } from "@/components/facilities";
import { sportLabel } from "@/lib/labels";

export type NextFree = { court_id: string; court: string; start_at: string };

/** B10 (0.9.0): what a player needs before tapping a time, on the booking page itself (it was only on Info): the
 *  courts per sport, how payment and cancellation work, the facilities the club confirmed, and the next free times,
 *  each one tap from a selected slot (the ?at=&court= the grid already understands). Read-only; the booking rules
 *  stay the database's. */
export default function ClubEssentials({ slug, timezone, courts, sportNames, paymentLine, cancelLine, windowDays, minMinutes, facilities, next }: {
  slug: string; timezone: string; courts: { sport: string }[]; sportNames: Record<string, string>;
  paymentLine: string; cancelLine: string; windowDays: number; minMinutes: number;
  facilities: Record<string, boolean | null>; next: NextFree[] | null;
}) {
  const bySport = [...courts.reduce((m, c) => m.set(c.sport, (m.get(c.sport) ?? 0) + 1), new Map<string, number>())];
  const has = FACILITIES.filter(([k]) => facilities[k] === true).map(([, label]) => label);
  const chip = "inline-flex min-h-8 items-center rounded-full border border-grid bg-white px-3 text-[13px]";
  return (
    <section aria-label="About booking here" className="space-y-3 px-4 pt-4 lg:px-0">
      <ul className="flex flex-wrap gap-1.5">
        {bySport.map(([sp, n]) => <li key={sp} className={chip}><b className="mr-1">{n}</b>{sportLabel(sp, sportNames[sp])} court{n === 1 ? "" : "s"}</li>)}
        <li className={chip}>{paymentLine}</li>
        <li className={chip}>{cancelLine}</li>
        <li className={chip}>Book up to {windowDays} days ahead</li>
        {has.slice(0, 4).map((f) => <li key={f} className={`${chip} text-muted`}>{f}</li>)}
        <li><Link href={`/club/${slug}/info`} className={`${chip} font-semibold text-turf`}>All details</Link></li>
      </ul>
      {next && next.length > 0 && (
        <div>
          <p className="text-sm font-semibold">Next free times <span className="font-normal text-muted">· {minMinutes} min, tap to choose</span></p>
          <ul className="mt-1.5 flex gap-1.5 overflow-x-auto pb-1" aria-label="Next free times">
            {next.map((n) => (
              <li key={n.court_id + n.start_at} className="shrink-0">
                <Link href={`/club/${slug}?at=${encodeURIComponent(n.start_at)}&court=${n.court_id}&dur=${minMinutes}`}
                  className="flex min-h-11 flex-col justify-center rounded-xl border border-turf/40 bg-turf-soft px-3 text-[13px] leading-tight text-turf">
                  <b>{formatInTimeZone(new Date(n.start_at), timezone, "EEE HH:mm")}</b><span>{n.court}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

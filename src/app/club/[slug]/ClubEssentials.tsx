import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { FACILITIES } from "@/components/facilities";
import { sportLabel } from "@/lib/labels";
import { mediaAlt, mediaUrl, type ClubMedia } from "@/lib/media";

export type NextFree = { court_id: string; court: string; start_at: string };

/** B10 (0.9.0): what a player needs before tapping a time, on the booking page itself (it was only on Info).
 *  Review 10 Dec: the club itself first: its photos, where it is (with directions) and the facilities it confirmed;
 *  then the booking facts and the next free times, each one tap from a selected slot (the ?at=&court= the grid already
 *  understands). Read-only; the booking rules stay the database's. Photos are optional (none: the block is left out). */
export default function ClubEssentials({ slug, clubName, timezone, courts, sportNames, paymentLine, cancelLine, windowDays, minMinutes, facilities, next,
  photos, place, address, directions }: {
  slug: string; clubName: string; timezone: string; courts: { sport: string }[]; sportNames: Record<string, string>;
  paymentLine: string; cancelLine: string; windowDays: number; minMinutes: number;
  facilities: Record<string, boolean | null>; next: NextFree[] | null;
  photos: ClubMedia[]; place: string | null; address: string | null; directions: string | null;
}) {
  const bySport = [...courts.reduce((m, c) => m.set(c.sport, (m.get(c.sport) ?? 0) + 1), new Map<string, number>())];
  const has = FACILITIES.filter(([k]) => facilities[k] === true).map(([, label]) => label);
  const chip = "inline-flex min-h-8 items-center rounded-full border border-grid bg-white px-3 text-[13px]";
  const shown = photos.slice(0, 5);
  const where = [address, place].filter(Boolean).join(" · ");
  return (
    <section aria-label="About this club" className="space-y-4 pt-4">
      {(shown.length > 0 || where || has.length > 0) && (
        <div className="lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-5">
          {shown.length > 0 && (
            <div>
              {/* phones: one swipeable row; desktop: the main photo large, the next ones beside it */}
              {/* tabIndex: a scrolling row of pictures has nothing focusable inside; keyboard users scroll it with the arrows (axe) */}
              <ul tabIndex={0} className="flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 pb-1 focus-visible:outline-2 focus-visible:outline-turf lg:hidden [scrollbar-width:none]" aria-label="Photos">
                {shown.map((m, i) => (
                  <li key={m.id} className="w-[86%] shrink-0 snap-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mediaUrl(m)} alt={mediaAlt(m, clubName, i + 1)} loading={i === 0 ? "eager" : "lazy"} width={m.width ?? 800} height={m.height ?? 500}
                      className="aspect-[16/10] w-full rounded-2xl border border-grid object-cover" />
                  </li>
                ))}
              </ul>
              <div className={`hidden gap-2 lg:grid ${shown.length > 1 ? "lg:grid-cols-[2fr_1fr]" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mediaUrl(shown[0])} alt={mediaAlt(shown[0], clubName, 1)} width={shown[0].width ?? 800} height={shown[0].height ?? 500}
                  className={`w-full rounded-2xl border border-grid object-cover ${shown.length > 1 ? "aspect-[4/3] h-full" : "aspect-[16/7]"}`} />
                {shown.length > 1 && (
                  <div className="grid gap-2">
                    {shown.slice(1, 3).map((m, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={m.id} src={mediaUrl(m)} alt={mediaAlt(m, clubName, i + 2)} loading="lazy" width={m.width ?? 400} height={m.height ?? 300}
                        className="aspect-[4/3] h-full w-full rounded-2xl border border-grid object-cover" />
                    ))}
                  </div>
                )}
              </div>
              {photos.length > 3 && <Link href={`/club/${slug}/info`} className="mt-1.5 hidden text-sm font-medium text-turf underline-offset-2 hover:underline lg:inline-block">All {photos.length} photos</Link>}
            </div>
          )}
          <div className="mt-3 space-y-3 px-4 lg:mt-0 lg:px-0">
            {where && (
              <div className="flex items-start gap-3 rounded-2xl border border-grid bg-white p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">Where</p>
                  <p className="mt-0.5 text-[15px] font-medium">{where}</p>
                </div>
                {directions && <a href={directions} target="_blank" rel="noreferrer"
                  className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-turf px-4 text-sm font-semibold text-white">Directions</a>}
              </div>
            )}
            {has.length > 0 && (
              <div className="rounded-2xl border border-grid bg-white p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Facilities</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Facilities">
                  {has.map((f) => <li key={f} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-turf-soft px-3 text-[13px] font-medium text-turf"><span aria-hidden>✓</span>{f}</li>)}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="space-y-3 px-4 lg:px-0">
        <ul className="flex flex-wrap gap-1.5">
          {bySport.map(([sp, n]) => <li key={sp} className={chip}><b className="mr-1">{n}</b>{sportLabel(sp, sportNames[sp])} court{n === 1 ? "" : "s"}</li>)}
          <li className={chip}>{paymentLine}</li>
          <li className={chip}>{cancelLine}</li>
          <li className={chip}>Book up to {windowDays} days ahead</li>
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
      </div>
    </section>
  );
}

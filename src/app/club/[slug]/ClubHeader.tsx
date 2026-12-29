import Link from "next/link";
import { directionsUrl } from "@/lib/places";
import FavouriteHeart, { FavouriteMessage } from "@/components/FavouriteHeart";
import { ClubLogo } from "@/components/ClubLogo";
import { IconPin } from "@/components/Icons";

export type ClubHead = {
  id: string; lat: number | string | null; lng: number | string | null;
  name: string; slug: string; open_time: string; close_time: string; location_url: string | null;
  town: string | null; district: string | null; sports: string[]; priceMin: number | null; priceMax: number | null;
  is_demo?: boolean | null;
  logo?: string | null;
};

/** "Town · District", without saying the same name twice ("Batroun · Batroun": C1). */
export function placeLine(town: string | null, district: string | null) {
  const parts = [town, district].filter((x): x is string => !!x);
  const uniq = parts.filter((x, i) => parts.findIndex((y) => y.trim().toLowerCase() === x.trim().toLowerCase()) === i);
  return uniq.join(" · ") || "Lebanon";
}

const TABS = [["", "Book"], ["/matches", "Games"], ["/coaches", "Coaches"], ["/info", "Info"]] as const;

export default function ClubHeader({ club, tab, signedIn = false }: { club: ClubHead; tab: "" | "/matches" | "/coaches" | "/info"; signedIn?: boolean }) {
  const directions = directionsUrl(club.lat, club.lng, club.location_url);
  const price = club.priceMin == null ? null : club.priceMin === club.priceMax ? `$${club.priceMin.toFixed(0)}/h` : `$${club.priceMin.toFixed(0)}–${club.priceMax!.toFixed(0)}/h`;
  // Direction A+ (approved 13 Dec): the club on a white band with its logo (initials without one), the place, hours,
  // price and Directions; the four tabs as one segmented control (Book, Games, Coaches, Info).
  return (
    <header className="relative left-1/2 right-1/2 -ms-[50vw] -me-[50vw] w-screen border-b border-grid bg-white">
      <div className="mx-auto max-w-[1200px] px-5 pb-4 pt-4 lg:px-10 lg:pt-8">
        <Link href="/courts" className="inline-flex min-h-11 items-center text-sm font-medium text-muted">‹ Courts</Link>
        <div className="mt-1 flex items-start gap-3.5">
          <ClubLogo name={club.name} url={club.logo} size={56} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em] lg:text-[34px]">{club.name}</h1>
            <p className="mt-0.5 text-[14px] text-muted lg:text-[15px]">{placeLine(club.town, club.district)} · {club.open_time.slice(0, 5)}–{club.close_time.slice(0, 5)}{price && <> · from {price}</>}</p>
          </div>
          <span className="shrink-0"><FavouriteHeart clubId={club.id} clubName={club.name} slug={club.slug} signedIn={signedIn} /></span>
        </div>
        <FavouriteMessage signedIn={signedIn} className="mt-1 text-muted" />
        {/* Said in words, at the size it is read at. The cover's own badge disappears into three
            pixels once a listing scales it down, so it cannot be what carries this. */}
        {club.is_demo && (
          <p className="mt-2 inline-block rounded-[7px] bg-sand-soft px-3 py-1 text-xs font-semibold text-sand-deep">
            Fictional demo club: this venue does not exist
          </p>
        )}
        {directions && <p className="mt-2 text-[14px]"><a className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-turf underline underline-offset-2" href={directions} target="_blank" rel="noreferrer"><IconPin size={16} filled className="text-cedar" />Directions</a></p>}
        {/* H8: at large text (Android 200 %) the tabs wrap onto a second row instead of pushing the page sideways */}
        <nav aria-label="Club" className="mt-3 flex flex-wrap gap-1 rounded-[12px] bg-slate-soft p-[3px] text-[15px]">
          {TABS.map(([t, label]) => (
            <Link key={t} href={`/club/${club.slug}${t}`} aria-current={tab === t ? "page" : undefined}
              className={`flex min-h-10 flex-1 items-center justify-center rounded-[9px] px-3 ${tab === t ? "bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,30,25,.08)]" : "font-medium text-muted hover:text-ink"}`}>{label}</Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

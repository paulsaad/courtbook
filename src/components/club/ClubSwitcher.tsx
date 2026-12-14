"use client";
import Link from "next/link";
import { ClubLogo, useClubLogos } from "@/components/ClubLogo";
import type { MyClub } from "@/lib/club/portal";

/** The workspace's club (with its logo, A+) and the switch to another club this account works at. */
export default function ClubSwitcher({ club, clubs, roleLabel }: { club: MyClub; clubs: MyClub[]; roleLabel: Record<string, string> }) {
  const logos = useClubLogos(clubs.map((c) => c.club_id).concat(club.club_id));
  return (
    <div className="border-b border-grid px-5 py-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Club</p>
      <div className="mt-1.5 flex items-center gap-2.5">
        <ClubLogo name={club.name} url={logos[club.club_id]} size={36} />
        <div className="min-w-0"><p className="truncate text-[15px] font-semibold" title={club.name}>{club.name}</p>
        <p className="text-sm text-muted">{roleLabel[club.role]}{club.published ? "" : " · not published"}</p></div>
      </div>
      {clubs.length > 1 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium text-turf">Switch club ({clubs.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {clubs.filter((c) => c.slug !== club.slug).map((c) => (
              <li key={c.slug}><Link href={`/staff/${c.slug}/overview`} className="flex min-h-10 items-center gap-2 rounded-[10px] px-2 py-1 text-sm hover:bg-paper"><ClubLogo name={c.name} url={logos[c.club_id]} size={24} /><span className="truncate">{c.name} · {roleLabel[c.role]}</span></Link></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

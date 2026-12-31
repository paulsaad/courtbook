"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { mediaUrl } from "@/lib/media";

/**
 * A club's logo (0.9.0, Direction A+; parity with the app's P11): the club's own `club_media` logo from the public
 * bucket, or the club's initials on the emerald tint. A logo that fails to load falls back to the initials.
 * Decorative: the club's name is always written beside it.
 */
export function clubInitials(name: string): string {
  return name.split(/\s+/).filter((w) => /[A-Za-z؀-ۿ]/.test(w[0] ?? "")).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "·";
}

export function ClubLogo({ name, url, size = 48, className = "" }: { name: string; url?: string | null; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[12px] border ${className}`;
  if (url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- public bucket image of unknown size; no optimisation step
      <img src={url} alt="" aria-hidden="true" width={size} height={size} onError={() => setFailed(true)} data-testid="club-logo"
        className={`${box} border-grid bg-white object-contain`} style={{ width: size, height: size }} />
    );
  }
  return (
    <span aria-hidden="true" data-testid="club-monogram" className={`${box} border-turf-soft-2 bg-turf-soft font-semibold text-turf-ink`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}>{clubInitials(name)}</span>
  );
}

/** Logos for a set of clubs (one read; a failure leaves the initials). */
export function useClubLogos(clubIds: string[]): Record<string, string> {
  const [logos, setLogos] = useState<Record<string, string>>({});
  const key = [...new Set(clubIds)].sort().join(",");
  useEffect(() => {
    if (!key) return;
    let alive = true;
    // optional: any failure (no table, a refused read, a client without it) leaves the initials
    try {
    createClient().from("club_media").select("club_id, path, external_url").eq("kind", "logo").in("club_id", key.split(","))
      .then(({ data, error }) => {
        if (!alive || error || !data) return;
        const m: Record<string, string> = {};
        for (const r of data as { club_id: string; path: string | null; external_url: string | null }[]) if (r.path || r.external_url) m[r.club_id] = mediaUrl(r);
        setLogos((prev) => ({ ...prev, ...m }));
      }, () => {});
    } catch { /* initials */ }
    return () => { alive = false; };
  }, [key]);
  return logos;
}

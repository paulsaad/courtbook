"use client";
import { useEffect, useRef, useState } from "react";

/** WS3 (14 Dec): a club photo that cannot be loaded (its storage object is missing, or the network failed) showed the
 *  browser's broken-image box with its alternative text inside it. Now the same space (no layout shift) shows a calm
 *  tinted panel with the club's initials, and it still tells screen readers which photo was meant. */
export default function ClubPhoto({ src, alt, clubName, className, width, height, loading }: {
  src: string; alt: string; clubName: string; className: string; width: number; height: number; loading?: "eager" | "lazy";
}) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // a server-rendered picture can fail before this component is hydrated, when onError is not attached yet
  useEffect(() => { const i = ref.current; if (i && i.complete && i.naturalWidth === 0) setFailed(true); }, []);
  if (failed) {
    const initials = clubName.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
    return (
      <div role="img" aria-label={`${alt} (photo unavailable)`} data-testid="club-photo-missing"
        className={`${className} flex items-center justify-center bg-turf-soft text-[28px] font-semibold text-turf-ink`}>
        <span aria-hidden="true">{initials || "•"}</span>
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={src} alt={alt} width={width} height={height} loading={loading} className={className} onError={() => setFailed(true)} />;
}

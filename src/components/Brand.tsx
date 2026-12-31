import Image from "next/image";

/**
 * MatchSlot marks (approved package, 3 Dec: brand/approved/MatchSlot_Approved_Brand_Complete). These are the package's
 * own images, copied byte for byte into public/brand; nothing is redrawn and the lettering is never set as text.
 * Each image's background is the dark emerald #002A19, so a mark always sits on that colour (`bg-night`).
 *
 *   Emblem      07_Compact/MatchSlot_Emblem.png    — beside a heading (home, sign-in)
 *   Wordmark    Emblem + 07_Compact/MatchSlot_Wordmark.png on a dark-emerald bar — the desktop top bars
 *   BrandBanner 06_Website/MatchSlot_Website_A.png — the website's logo with FIND • BOOK • PLAY (home)
 *   BrandLogoLight 09_Transparent/MatchSlot_Emerald_B.png — the transparent emerald logo for light pages (sign-in, as the
 *               app's sign-in screen); real transparency, so it sits directly on the page background
 */
export function Emblem({ size = 28, className = "" }: { size?: number; className?: string }) {
  return <Image src="/brand/matchslot-emblem.png" width={size} height={size} alt="" aria-hidden="true" className={`shrink-0 rounded-[22%] ${className}`} />;
}

const WORDMARK_RATIO = 650 / 90;
export function Wordmark({ size = 24 }: { size?: number }) {
  const h = Math.round(size * 0.62);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-xl bg-night px-2" style={{ height: Math.round(size * 1.6) }}>
      <Image src="/brand/matchslot-emblem.png" width={Math.round(size * 1.3)} height={Math.round(size * 1.3)} alt="" aria-hidden="true" />
      <Image src="/brand/matchslot-wordmark.png" width={Math.round(h * WORDMARK_RATIO)} height={h} alt="MatchSlot" />
    </span>
  );
}

export function BrandBanner({ className = "" }: { className?: string }) {
  return (
    <Image src="/brand/matchslot-website-a.png" width={1000} height={260} priority alt="MatchSlot: Find, Book, Play"
      className={`h-auto w-full max-w-[420px] rounded-2xl ${className}`} />
  );
}

export function BrandLogoLight({ size = 156 }: { size?: number }) {
  return <Image src="/brand/matchslot-emerald-b.png" width={size} height={size} priority alt="MatchSlot: Find, Book, Play" className="self-center" />;
}

/**
 * Website visual design v1 (approved 4 Dec; standards v1.2). The CANONICAL standalone emblem, shared with the app:
 * the emblem region of the approved transparent logos, cut above the slogan with no pixel changed (verified in
 * Brand.test.tsx): `matchslot-emblem-light.png` from 09_Transparent/MatchSlot_Emerald_B (light grounds) and
 * `matchslot-emblem-dark.png` from 09_Transparent/MatchSlot_White_A (dark grounds). Never an app icon, tile, rounded
 * square or outline inside the interface; never stretched (the width follows the original 1069 × 906 / 1068 × 906).
 * The full approved logo (emblem, lettering and slogan as drawn) is for branding screens only: sign-in, 18+, under 18.
 */
const EMBLEM = { light: { src: "/brand/matchslot-emblem-light.png", w: 1069 }, dark: { src: "/brand/matchslot-emblem-dark.png", w: 1068 } } as const;
const EMBLEM_H = 906;

export function EmblemMark({ height, tone, className = "" }: { height: number; tone: "light" | "dark"; className?: string }) {
  const e = EMBLEM[tone];
  const width = Math.round((height * e.w) / EMBLEM_H);
  return <Image src={e.src} width={width} height={height} alt="" aria-hidden="true" priority className={`block shrink-0 ${className}`} style={{ width, height }} />;
}

/** FIND • BOOK • PLAY: capitals, red separators (signature red: a graphic, not text). Read as words. */
export function Slogan({ className = "" }: { className?: string }) {
  const dot = <span aria-hidden="true" className="text-signature" style={{ fontSize: "1.5em", lineHeight: 0, verticalAlign: "-0.12em" }}>•</span>;
  // a11y (WS11): aria-label is not allowed on a plain span; the words are read from visually hidden text instead
  return <span dir="ltr" className={`font-brand whitespace-nowrap font-semibold uppercase ${className}`}><span className="sr-only">Find, book, play</span><span aria-hidden="true">FIND {dot} BOOK {dot} PLAY</span></span>;
}

/** The desktop top bar's identity: emblem 64 high and MatchSlot at 24 (A+ amendment 6), one identity per screen. */
export function BarLockup() {
  return (
    <span className="flex items-center gap-3 text-turf">
      <EmblemMark height={64} tone="light" />
      <span className="font-brand text-[24px] font-[700] leading-none tracking-[-0.015em]">MatchSlot</span>
    </span>
  );
}

/** The phone Home header (Direction A+, on the light page): emblem 64 high, MatchSlot at 24 Bold, FIND • BOOK • PLAY at
 *  the standard's 12 px beneath. Brand artwork: fixed pixel sizes, so the lockup does not grow with the text size. */
export function HomeLockup() {
  return (
    <span className="flex items-center gap-2.5 text-turf">
      <EmblemMark height={64} tone="light" />
      <span className="flex flex-col gap-[6px]">
        <span className="font-brand text-[24px] font-[700] leading-none tracking-[-0.015em]">MatchSlot</span>
        <Slogan className="text-[12px] leading-none tracking-[0.18em]" />
      </span>
    </span>
  );
}

/** Staff, admin and the coach workspace bars (A+): the light emblem at 36 and MatchSlot at 18; one identity per bar. */
export function CompactLockup({ narrowEmblemOnly = false }: { narrowEmblemOnly?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-turf">
      <EmblemMark height={36} tone="light" />
      {/* a crowded phone bar (admin: Dashboard, Applications with its count, and Profile beside it) shows the emblem
          alone below 480 px; the name stays for screen readers */}
      <span className={`font-brand text-[18px] font-[700] leading-none tracking-[-0.015em] ${narrowEmblemOnly ? "max-[479px]:sr-only" : ""}`}>MatchSlot</span>
    </span>
  );
}

/** The full approved logo for branding screens: White A on dark emerald, Emerald B on light. */
export function FullLogo({ size, tone, className }: { size: number; tone: "light" | "dark"; className?: string }) {
  const src = tone === "dark" ? "/brand/matchslot-white-a.png" : "/brand/matchslot-emerald-b.png";
  // with a className the caller sets the (responsive) width; the height follows the square artwork
  return <Image src={src} width={size} height={size} priority alt="MatchSlot: Find, Book, Play" className={`block ${className ?? ""}`} style={className ? { height: "auto" } : { width: size, height: size }} />;
}

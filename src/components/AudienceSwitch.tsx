import Link from "next/link";

/** The two audiences of the website (Paul's brief 16 Dec, WS2): Player (everything else) and Club Owner (/for-clubs).
 *  A pair of plain links styled as a quiet segmented control; the current side is marked for screen readers. On the
 *  emerald club hero it is drawn light ("onDark"). Choosing a side grants nothing: it only opens a page. */
export default function AudienceSwitch({ current, onDark = false }: { current: "player" | "owner"; onDark?: boolean }) {
  const base = "inline-flex min-h-9 items-center rounded-full px-4 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2";
  const on = onDark ? "bg-white text-turf focus-visible:outline-white" : "bg-turf text-white focus-visible:outline-turf";
  const off = onDark ? "text-white/85 hover:text-white focus-visible:outline-white" : "text-muted hover:text-ink focus-visible:outline-turf";
  return (
    <nav aria-label="Who MatchSlot is for" data-testid="audience-switch"
      className={`inline-flex w-fit items-center gap-1 rounded-full p-1 ${onDark ? "border border-white/30 bg-white/10" : "border border-grid bg-white"}`}>
      <Link href="/" aria-current={current === "player" ? "page" : undefined} className={`${base} ${current === "player" ? on : off}`}>Player</Link>
      <Link href="/for-clubs" aria-current={current === "owner" ? "page" : undefined} className={`${base} ${current === "owner" ? on : off}`}>Club Owner</Link>
    </nav>
  );
}

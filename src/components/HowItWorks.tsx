import Link from "next/link";
import { IconSearch, IconCalendar, IconRacket } from "@/components/Icons";

/** WS2 (14 Dec, restrained refinement): signed-out visitors saw the search and three tiles, then an empty page (phone)
 *  or an empty right half (desktop): an enlarged app, not a sports brand. This panel fills the hero's existing slot
 *  (where a signed-in player sees their next booking) with what MatchSlot does, on the emerald brand colour, in three
 *  steps. Words only, no photographs. The payment line follows the deployment: while no real online provider is ready
 *  (onlineReady.ts), every real club is paid at the club, so it says so; it never promises online payment. */
export default function HowItWorks({ payAtClub }: { payAtClub: boolean }) {
  const steps = [
    { Icon: IconSearch, title: "Find", text: "Free courts, open games and coaches near you, today and this week." },
    { Icon: IconCalendar, title: "Book", text: payAtClub ? "Reserve in a few taps. You pay at the club; nothing is paid through MatchSlot." : "Reserve in a few taps, at the price shown before you confirm." },
    { Icon: IconRacket, title: "Play", text: "Your booking is confirmed straight away. Cancel free of charge until the club's cut-off, shown before you book." },
  ];
  return (
    <section aria-labelledby="how-h" data-testid="home-how" className="relative overflow-hidden rounded-[18px] bg-turf p-5 text-white shadow-[var(--shadow-card)] lg:p-8">
      {/* court lines: decoration only */}
      <svg aria-hidden="true" className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 text-white/10 lg:-right-10 lg:-top-10 lg:h-72 lg:w-72" viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="20" y="20" width="160" height="160" rx="6" /><line x1="100" y1="20" x2="100" y2="180" /><line x1="20" y1="100" x2="180" y2="100" /><circle cx="100" cy="100" r="22" />
      </svg>
      <h2 id="how-h" className="relative text-[18px] font-semibold lg:text-[22px]">How MatchSlot works</h2>
      <ol className="relative mt-4 flex flex-col gap-4 lg:mt-6 lg:gap-5">
        {steps.map(({ Icon, title, text }, i) => (
          <li key={title} className="flex items-start gap-3">
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-turf"><Icon size={20} /></span>
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold lg:text-[17px]"><span className="sr-only">Step {i + 1}: </span>{title}</span>
              <span className="block text-[14px] leading-snug text-white/85">{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="relative mt-5 border-t border-white/20 pt-4 text-[14px] text-white/85 lg:mt-6">
        Run a club?{" "}
        <Link href="/support" className="inline-flex min-h-6 items-center font-semibold text-white underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Talk to us</Link>
      </p>
    </section>
  );
}

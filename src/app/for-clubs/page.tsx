import Link from "next/link";
import AudienceSwitch from "@/components/AudienceSwitch";
import { createClient } from "@/lib/supabase/server";
import { IconCalendar, IconCheck, IconClock, IconCoins, IconCourt, IconUsers } from "@/components/Icons";
import { realOnlinePaymentReady } from "@/lib/payments/onlineReady";
import { CONTACT_EMAIL } from "@/lib/legal";

export const metadata = {
  title: "For clubs · MatchSlot",
  description: "Run your padel, tennis or football club on MatchSlot: bookings around the clock, a desk calendar, your team and your players in one place.",
};

/** The club landing page (Paul's brief 16 Dec, WS2): the "Club Owner" side of MatchSlot. Public, works signed out.
 *  Promises only what exists today (desk calendar, roles, player bookings, payment at the club; online payment is
 *  shown only when it is really available). One account for players and owners: registering a club asks the person
 *  to sign in, and choosing "Club Owner" grants nothing until MatchSlot approves the application. */
export default async function ForClubsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  let member: { slug: string } | null = null;
  let hasApplications = false;
  if (user) {
    const [clubs, apps] = await Promise.all([supabase.rpc("my_clubs"), supabase.rpc("my_club_applications")]);
    member = ((clubs.data ?? []) as { slug: string }[])[0] ?? null;
    hasApplications = Array.isArray(apps.data) && apps.data.length > 0;
  }
  const payAtClub = !realOnlinePaymentReady();
  const manageHref = member ? `/staff/${member.slug}` : !user ? "/login?next=/staff" : hasApplications ? "/for-clubs/applications" : "/staff";
  const features = [
    { Icon: IconClock, title: "Bookings around the clock", text: "Players see your available courts and book in a few taps, on the app and the website." },
    { Icon: IconCalendar, title: "One desk calendar", text: "Walk-ins, phone bookings, blocks and closures next to the app bookings, on any screen." },
    { Icon: IconUsers, title: "Your team, your rules", text: "Owner, manager and reception, each with the right access. Your hours, prices and cancellation policy." },
    { Icon: IconCoins, title: payAtClub ? "Paid at your club" : "Clear payments", text: payAtClub ? "Players pay you at the club, as today. The desk records each payment and the day's cash." : "Every payment recorded, at the desk or online, with daily totals." },
  ];
  const steps = [
    { title: "Apply", text: "Tell us about your club and how we can confirm you represent it. About five minutes." },
    { title: "Set up", text: "Once approved, add your courts, opening hours and prices, and invite your team." },
    { title: "Publish", text: "When everything is in place, you publish the club and players can book." },
  ];
  return (
    <main id="main" className="flex min-h-screen flex-col pb-28">
      <section className="relative overflow-hidden bg-turf text-white">
        <svg aria-hidden="true" className="pointer-events-none absolute -end-20 -top-10 h-80 w-80 text-white/10 lg:h-[30rem] lg:w-[30rem]" viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="20" y="20" width="160" height="160" rx="6" /><line x1="100" y1="20" x2="100" y2="180" /><line x1="20" y1="100" x2="180" y2="100" /><circle cx="100" cy="100" r="22" />
        </svg>
        <div className="relative mx-auto flex max-w-md flex-col gap-5 px-5 pb-12 pt-12 md:max-w-2xl lg:max-w-[1040px] lg:pb-20 lg:pt-20">
          <AudienceSwitch current="owner" onDark />
          <h1 className="max-w-[16ch] text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] lg:text-[56px]">Run your club on MatchSlot</h1>
          <p className="max-w-[46ch] text-[16px] leading-relaxed text-white/85 lg:text-[19px]">Fill your courts, keep the desk in one calendar, and bring your players with you.</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link href="/for-clubs/apply" data-testid="register-club" className="inline-flex min-h-12 items-center justify-center rounded-[14px] bg-white px-6 text-[16px] font-semibold text-turf focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Register your club</Link>
            <Link href={manageHref} data-testid="manage-club" className="inline-flex min-h-12 items-center justify-center rounded-[14px] border border-white/50 px-6 text-[16px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Manage your club</Link>
          </div>
          {hasApplications && <Link href="/for-clubs/applications" className="text-[15px] font-semibold text-white underline underline-offset-4">Your applications</Link>}
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-md flex-col gap-12 px-5 pt-10 md:max-w-2xl lg:max-w-[1040px] lg:gap-16 lg:pt-16">
        <section aria-labelledby="what-h">
          <h2 id="what-h" className="text-[22px] font-semibold tracking-[-0.015em] lg:text-[30px]">What your club gets</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {features.map(({ Icon, title, text }) => (
              <li key={title} className="card flex gap-4 p-5">
                <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-turf-soft text-turf"><Icon size={22} /></span>
                <span><span className="block text-[16px] font-semibold">{title}</span><span className="mt-1 block text-[15px] leading-snug text-muted">{text}</span></span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="how-h">
          <h2 id="how-h" className="text-[22px] font-semibold tracking-[-0.015em] lg:text-[30px]">How it works</h2>
          <ol className="mt-5 grid gap-4 lg:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className="flex gap-4 rounded-[18px] border border-grid bg-white p-5">
                <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-turf text-[15px] font-semibold text-white">{i + 1}</span>
                <span><span className="block text-[16px] font-semibold"><span className="sr-only">Step {i + 1}: </span>{s.title}</span><span className="mt-1 block text-[15px] leading-snug text-muted">{s.text}</span></span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="trust-h" className="grid gap-6 lg:grid-cols-2">
          <div>
            <h2 id="trust-h" className="text-[22px] font-semibold tracking-[-0.015em] lg:text-[30px]">Checked once, then it&apos;s yours</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">MatchSlot confirms that you represent the club before you can manage it, so nobody else can claim it. You choose the check: a code on the club&apos;s official page, a call to its public number, or its registration number. No formal paperwork is required.</p>
          </div>
          <ul className="flex flex-col gap-3 text-[15px]">
            {["One MatchSlot account for playing and for running your club", "Nothing is visible to players until you publish", "Several clubs under the same account", "Your club's own booking page to share with your players"].map((t) => (
              <li key={t} className="flex gap-3"><span aria-hidden="true" className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-turf-soft text-turf"><IconCheck size={14} /></span>{t}</li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col items-start gap-4 rounded-[18px] border border-grid bg-white p-6 lg:flex-row lg:items-center lg:justify-between lg:p-8">
          <div className="flex min-w-0 max-w-full items-center gap-4">
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-turf-soft text-turf"><IconCourt size={24} /></span>
            <div className="min-w-0"><p className="text-[18px] font-semibold">Ready when you are</p><p className="text-[15px] text-muted break-words">Questions first? <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-turf underline underline-offset-2">{CONTACT_EMAIL}</a></p></div>
          </div>
          <Link href="/for-clubs/apply" className="inline-flex min-h-12 items-center justify-center rounded-[14px] bg-turf px-6 text-[16px] font-semibold text-white">Register your club</Link>
        </section>
      </div>
    </main>
  );
}

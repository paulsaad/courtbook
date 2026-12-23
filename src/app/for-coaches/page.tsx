import Link from "next/link";
import AudienceSwitch from "@/components/AudienceSwitch";
import { createClient } from "@/lib/supabase/server";
import { IconCalendar, IconChat, IconCheck, IconCoach, IconCoins, IconUsers } from "@/components/Icons";
import { CONTACT_EMAIL } from "@/lib/legal";

export const metadata = {
  title: "For coaches · MatchSlot",
  description: "Coach on MatchSlot: your own listing, clients, lessons and calendar, at any club or on your own.",
};

/** The coach landing page (Paul, 19 Dec): the "Coach" side of MatchSlot, independent of any club. Public, works
 *  signed out. Promises only what exists today (0159–0161: the listing after approval, clients with link codes,
 *  individual and group lessons, hours and days off, recorded payments, lesson chat). Choosing "Coach" grants
 *  nothing: applying needs a signed-in, verified, 18+ account and MatchSlot's approval (server checks), and the
 *  workspace opens only for an account that has a coach profile (/coach/workspace redirects otherwise). */
export default async function ForCoachesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  let isCoach = false;
  let applied = false;
  if (user) {
    const { data } = await supabase.rpc("my_coach_application");
    const mine = (data ?? {}) as { application?: { status?: string } | null; coach?: { id?: string } | null };
    isCoach = !!mine.coach?.id;
    applied = !!mine.application;
  }
  const primary = isCoach
    ? { href: "/coach/workspace", label: "Open your coach workspace", testId: "coach-workspace" }
    : { href: "/coach/apply", label: applied ? "Your coach application" : "Apply as a coach", testId: "coach-apply" };
  const features = [
    { Icon: IconCoach, title: "Your own listing", text: "Once approved, players find you in Find a coach: your sports, levels, town, prices and lesson types." },
    { Icon: IconUsers, title: "Your clients", text: "Keep your client list. A player can link their MatchSlot account with a one-time code you give them." },
    { Icon: IconCalendar, title: "Lessons and calendar", text: "Individual and group lessons, at a club or a place you choose. Your working hours and days off." },
    { Icon: IconCoins, title: "Payments recorded", text: "Record what each player paid, in cash or by transfer, and see your totals. Lessons are paid to you, not through MatchSlot." },
    { Icon: IconChat, title: "Lesson chat", text: "One chat per lesson with the players taking part." },
  ];
  const steps = [
    { title: "Apply", text: "Your sports, levels, town and prices. A verified email and 18 or over. A few minutes." },
    { title: "Reviewed", text: "MatchSlot checks your application and tells you the decision by email." },
    { title: "Coach", text: "You are listed, and your workspace opens: clients, lessons, calendar and payments." },
  ];
  return (
    <main id="main" className="flex min-h-screen flex-col pb-28">
      <section className="relative overflow-hidden bg-turf text-white">
        <div className="relative mx-auto flex max-w-md flex-col gap-5 px-5 pb-12 pt-12 md:max-w-2xl lg:max-w-[1040px] lg:pb-16 lg:pt-16">
          <AudienceSwitch current="coach" onDark />
          <h1 className="max-w-[18ch] text-[32px] font-semibold leading-[1.08] tracking-[-0.025em] lg:text-[48px]">Coach on MatchSlot</h1>
          <p className="max-w-[46ch] text-[16px] leading-relaxed text-white/85 lg:text-[18px]">Your listing, clients, lessons and calendar in one place. At any club, or on your own.</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link href={primary.href} data-testid={primary.testId} className="inline-flex min-h-12 items-center justify-center rounded-[14px] bg-white px-6 text-[16px] font-semibold text-turf focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">{primary.label}</Link>
            <Link href="/coaches" className="inline-flex min-h-12 items-center justify-center rounded-[14px] border border-white/50 px-6 text-[16px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">See the coach directory</Link>
          </div>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-md flex-col gap-12 px-5 pt-10 md:max-w-2xl lg:max-w-[1040px] lg:gap-16 lg:pt-16">
        <section aria-labelledby="coach-what-h">
          <h2 id="coach-what-h" className="text-[22px] font-semibold tracking-[-0.015em] lg:text-[30px]">What you get</h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {features.map(({ Icon, title, text }) => (
              <li key={title} className="card flex gap-4 p-5">
                <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-turf-soft text-turf"><Icon size={22} /></span>
                <span><span className="block text-[16px] font-semibold">{title}</span><span className="mt-1 block text-[15px] leading-snug text-muted">{text}</span></span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="coach-how-h">
          <h2 id="coach-how-h" className="text-[22px] font-semibold tracking-[-0.015em] lg:text-[30px]">How it works</h2>
          <ol className="mt-5 grid gap-4 lg:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className="flex gap-4 rounded-[18px] border border-grid bg-white p-5">
                <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-turf text-[15px] font-semibold text-white">{i + 1}</span>
                <span><span className="block text-[16px] font-semibold"><span className="sr-only">Step {i + 1}: </span>{s.title}</span><span className="mt-1 block text-[15px] leading-snug text-muted">{s.text}</span></span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="coach-free-h" className="grid gap-6 lg:grid-cols-2">
          <div>
            <h2 id="coach-free-h" className="text-[22px] font-semibold tracking-[-0.015em] lg:text-[30px]">Independent, and free</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">You do not need a club to coach on MatchSlot. MatchSlot charges no fee and takes no part of your lessons.</p>
          </div>
          <ul className="flex flex-col gap-3 text-[15px]">
            {["One MatchSlot account for playing and for coaching", "Players see only what you put on your listing", "Your client list and notes are yours alone", "Book a court for a lesson at any club on MatchSlot"].map((t) => (
              <li key={t} className="flex gap-3"><span aria-hidden="true" className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-turf-soft text-turf"><IconCheck size={14} /></span>{t}</li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col items-start gap-4 rounded-[18px] border border-grid bg-white p-6 lg:flex-row lg:items-center lg:justify-between lg:p-8">
          <div className="flex min-w-0 max-w-full items-center gap-4">
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-turf-soft text-turf"><IconCoach size={24} /></span>
            <div className="min-w-0"><p className="text-[18px] font-semibold">Ready when you are</p><p className="text-[15px] text-muted break-words">Questions first? <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-turf underline underline-offset-2">{CONTACT_EMAIL}</a></p></div>
          </div>
          <Link href={primary.href} className="inline-flex min-h-12 items-center justify-center rounded-[14px] bg-turf px-6 text-[16px] font-semibold text-white">{primary.label}</Link>
        </section>
      </div>
    </main>
  );
}

import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/server";
import { allLoaded } from "@/lib/load";
import { loadRefDataChecked as loadRefData } from "@/lib/refData";
import { nowMs } from "@/lib/time";
import InstallHint from "@/components/InstallHint";
import HomeClient from "@/components/HomeClient";
import type { OpenMatch } from "@/components/Discover";
import { agendaPill, type AgendaRow } from "@/lib/agenda";
import { gameTitle } from "@/lib/noticeText";
import { nextHeading } from "@/lib/labels";
import { TicketCard } from "@/components/Ticket";
import HowItWorks from "@/components/HowItWorks";
import { realOnlinePaymentReady } from "@/lib/payments/onlineReady";

const TZ = "Asia/Beirut";

export default async function Home() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const ref = await loadRefData(supabase);

  if (!user) {
    // Signed out: the same Home; the phone tab bar's last tab and the desktop bar's button are Sign in (decision A)
    return (
      <main className="flex min-h-screen flex-col">
        <HomeClient areas={ref.areas} sports={ref.sports} initialMatches={[]} signedIn={false} notice={<InstallHint />}
          next={<HowItWorks payAtClub={!realOnlinePaymentReady()} />} />
      </main>
    );
  }

  const [{ data: matches }, { data: agenda }] = allLoaded(await Promise.all([
    supabase.rpc("open_matches", { p_limit: 6 }),
    supabase.rpc("my_agenda"),
  ]), "your home page");
  const now = nowMs();
  const nx = ((agenda ?? []) as AgendaRow[])
    .filter((r) => r.status !== "cancelled" && r.status !== "no_show" && new Date(r.end_at ?? r.start_at).getTime() > now)
    .sort((a, b) => a.start_at.localeCompare(b.start_at))[0] ?? null;

  const next = nx && (() => {
    const tz = nx.timezone ?? TZ;
    const time = `${formatInTimeZone(new Date(nx.start_at), tz, "HH:mm")}${nx.end_at ? `–${formatInTimeZone(new Date(nx.end_at), tz, "HH:mm")}` : ""}`;
    const [status, pillCls] = agendaPill(nx);   // the app's words (Aux, 4 Dec): Confirmed, You're organising, Joined, Requested
    // Direction A+ (13 Dec): the next booking or game as the booking ticket (emerald date stub)
    return (
      <section className="flex flex-col gap-3" aria-labelledby="home-next-h">
        <h2 id="home-next-h" className="text-[18px] font-semibold lg:text-[22px]">{nextHeading(nx.kind)}</h2>
        <Link href={nx.kind === "booking" ? `/bookings/${nx.id}` : `/matches/${nx.id}`} data-testid="home-next"
          className="rounded-[18px] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf">
          <TicketCard date={formatInTimeZone(new Date(nx.start_at), tz, "EEEE d MMMM")} time={time}
            title={`${(nx.kind === "booking" ? nx.title : gameTitle(nx.title)) ?? (nx.kind === "booking" ? "Court" : "Game")} · ${nx.club_name}`}
            pill={status} pillClass={pillCls} />
        </Link>
      </section>
    );
  })();

  return (
    <main className="flex min-h-screen flex-col">
      <HomeClient areas={ref.areas} sports={ref.sports} initialMatches={(matches ?? []) as OpenMatch[]} signedIn next={next} notice={<InstallHint />} />
    </main>
  );
}

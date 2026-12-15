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

const TZ = "Asia/Beirut";

export default async function Home() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const ref = await loadRefData(supabase);

  if (!user) {
    // Signed out: the same Home; the phone tab bar's last tab and the desktop bar's button are Sign in (decision A)
    return (
      <main className="flex min-h-screen flex-col">
        <HomeClient areas={ref.areas} sports={ref.sports} initialMatches={[]} signedIn={false} notice={<InstallHint />} />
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
    const when = `${formatInTimeZone(new Date(nx.start_at), tz, "EEE d MMM")} · ${formatInTimeZone(new Date(nx.start_at), tz, "HH:mm")}${nx.end_at ? `–${formatInTimeZone(new Date(nx.end_at), tz, "HH:mm")}` : ""}`;
    const [status, pillCls] = agendaPill(nx);   // the app's words (Aux, 4 Dec): Confirmed, You're organising, Joined, Requested
    return (
      <Link href={nx.kind === "booking" ? `/bookings/${nx.id}` : `/matches/${nx.id}`} data-testid="home-next"
        className="card flex flex-col gap-2 p-4 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:gap-3 lg:p-7">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{nextHeading(nx.kind)}</h2>
          <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${pillCls}`}>{status}</span>
        </div>
        <div className="text-[19px] font-bold lg:text-[28px]">{when}</div>
        <div className="text-[14px] text-muted lg:text-[16px]">{(nx.kind === "booking" ? nx.title : gameTitle(nx.title)) ?? (nx.kind === "booking" ? "Court" : "Game")} · {nx.club_name}</div>
      </Link>
    );
  })();

  return (
    <main className="flex min-h-screen flex-col">
      <HomeClient areas={ref.areas} sports={ref.sports} initialMatches={(matches ?? []) as OpenMatch[]} signedIn next={next} notice={<InstallHint />} />
    </main>
  );
}

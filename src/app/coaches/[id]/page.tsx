import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { todayIn } from "@/lib/time";
import { normalizePhone, waNumber } from "@/lib/phone";
import { codeList, sportList } from "@/lib/labels";
import { isMalformedId } from "@/lib/ids";
import CoachReport from "./CoachReport";
import RequestLesson, { type RequestOffering } from "./RequestLesson";
import { pendingCount, readRequests, type RpcClient } from "@/lib/lessonRequests";
import Avatar from "@/components/Avatar";
import { photoUrl } from "@/lib/playerPhoto/shared";
import { usd } from "@/lib/coaching";

/** 0160: the public profile's extra parts (offerings, qualifications, personal hours, town, photo). */
type Pub = { profile_id: string; independent: boolean; town: string | null; photo_version: number | null;
  offerings: { kind: string; sport: string; minutes: number; price_usd: number; capacity: number }[];
  qualifications: { title: string; issuer: string | null; year: number | null }[];
  hours: { weekday: number; start: string; end: string }[]; days_off: string[] };
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Card = { coach_id: string; name: string | null; sports: string[]; levels: string[]; price_usd: number; bio: string | null; whatsapp: string | null; clubs: { id: string; name: string; slug: string; timezone: string }[] };
type Win = { day: string; start_time: string; end_time: string; source: string };

export default async function CoachPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ club?: string }> }) {
  const { id } = await params;
  const { club: qClub } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/coaches/${id}`);
  const cardRead = await supabase.rpc("coach_card", { p_coach: id });
  // a malformed id (a link cut short when shared, a typo) names no coach: Not found, not a failed read
  if (isMalformedId(cardRead.error)) notFound();
  const { data } = loaded(cardRead, "this coach");
  const card = ((data ?? []) as Card[])[0];
  if (!card) notFound();
  const { data: pubData } = loaded(await supabase.rpc("coach_public_profile", { p_coach: id }), "this coach");
  const pub = (pubData ?? null) as Pub | null;
  const { data: sportRows } = loaded(await supabase.from("sports").select("code, name_en"), "this coach");   // the catalogue's names
  const sportNames = new Map(((sportRows ?? []) as { code: string; name_en: string }[]).map((x) => [x.code, x.name_en]));
  const club = card.clubs.find((c) => c.slug === qClub) ?? card.clubs[0];
  const from = club ? todayIn(club.timezone) : new Date().toISOString().slice(0, 10);
  const { data: win } = club ? loaded(await supabase.rpc("coach_availability", { p_coach: id, p_club: club.id, p_from: from, p_days: 7 }), "this coach") : { data: [] };
  const windows = (win ?? []) as Win[];
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(`${from}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  const { data: me } = loaded(await supabase.from("profiles").select("name").eq("id", user.id).single(), "this coach");
  const { data: myCoach } = await supabase.rpc("my_coach_id").then((r) => r, () => ({ data: null }));   // no Report on one's own page
  // 0163 (development): a lesson request at this club, individual lessons only, inside the coach's free times. Hidden
  // when the database has no request functions, on one's own page, or without a club or an individual offering.
  const now = new Date().getTime();
  let request: { offerings: RequestOffering[]; free: { starts_at: string; ends_at: string }[]; pending: number; pendingWithCoach: number } | null = null;
  if (club && myCoach !== id) {
    const reqs = await readRequests(supabase as unknown as RpcClient).catch(() => null);
    const { data: offs } = reqs ? loaded(await supabase.from("coach_offerings").select("id, kind, sport, minutes, price_usd").eq("coach_id", id).eq("active", true).eq("kind", "individual").order("minutes"), "this coach") : { data: [] };
    const offerings = ((offs ?? []) as { id: string; sport: string; minutes: number; price_usd: number }[])
      .map((o) => ({ id: o.id, sport: o.sport, sportName: sportNames.get(o.sport) ?? o.sport, minutes: o.minutes, price_usd: Number(o.price_usd) }));
    if (reqs && offerings.length > 0) {
      const { data: free } = loaded(await supabase.rpc("coach_free_times", { p_coach: id, p_club: club.id, p_from: from, p_days: 7 }), "this coach");
      request = { offerings, free: (free ?? []) as { starts_at: string; ends_at: string }[], pending: pendingCount(reqs.mine, now), pendingWithCoach: pendingCount(reqs.mine, now, id) };
    }
  }
  const e164 = card.whatsapp ? normalizePhone(card.whatsapp) : null;
  const waNum = e164 ? waNumber(e164) : null;
  const waText = encodeURIComponent(`Hi ${card.name ?? ""}, I found you on MatchSlot${club ? ` (${club.name})` : ""}. I'd like to book a session.${me?.name ? ` Thanks, ${me.name}` : ""}`);

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pb-28">
      <Link href={club ? `/club/${club.slug}/coaches` : "/coaches"} className="text-sm text-muted">‹ Coaches</Link>
      <div>
        <div className="flex items-center gap-3">
          <Avatar name={card.name} src={pub?.photo_version ? photoUrl(pub.profile_id, pub.photo_version) : null} size={64} />
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-baseline justify-between gap-x-3"><h1 className="text-[28px] font-bold tracking-[-0.02em]">{card.name ?? "Coach"}</h1><span className="text-lg font-semibold">${Number(card.price_usd).toFixed(0)}/h</span></div></div>
        </div>
        <p className="mt-1 text-sm text-muted">{sportList(card.sports, sportNames)}{card.levels.length ? ` · ${codeList(card.levels)}` : ""}{pub?.town ? ` · ${pub.town}` : ""}{pub?.independent ? " · Independent coach" : ""}</p>
        {card.bio && <p className="mt-2">{card.bio}</p>}
        {card.clubs.length > 1 && (
          <div className="mt-3 flex gap-2">{card.clubs.map((c) => <Link key={c.id} href={`/coaches/${id}?club=${c.slug}`} className={`rounded-full border px-3 py-1 text-sm ${c.id === club?.id ? "border-turf bg-turf text-white" : "border-grid bg-white"}`}>{c.name}</Link>)}</div>
        )}
      </div>

      {pub && pub.offerings.length > 0 && (
        <section className="rounded-2xl border border-grid bg-white p-4" data-testid="coach-offerings">
          <h2 className="mb-2 font-medium">Lessons and prices</h2>
          <ul className="divide-y divide-grid text-sm">{pub.offerings.map((o, i) => (
            <li key={i} className="flex justify-between gap-3 py-2"><span>{o.kind === "group" ? `Group (up to ${o.capacity})` : "Individual"} · {sportNames.get(o.sport) ?? o.sport} · {o.minutes} min</span><b>{usd(o.price_usd)}{o.kind === "group" ? " per person" : ""}</b></li>))}</ul>
        </section>
      )}
      {pub && pub.qualifications.length > 0 && (
        <section className="rounded-2xl border border-grid bg-white p-4">
          <h2 className="mb-2 font-medium">Qualifications</h2>
          <ul className="list-disc ps-5 text-sm">{pub.qualifications.map((q, i) => <li key={i}>{q.title}{q.issuer ? `, ${q.issuer}` : ""}{q.year ? ` (${q.year})` : ""}</li>)}</ul>
        </section>
      )}
      {!club && pub && pub.hours.length > 0 && (
        <section className="rounded-2xl border border-grid bg-white p-4">
          <h2 className="mb-2 font-medium">Usual hours</h2>
          <ul className="text-sm">{pub.hours.map((h, i) => <li key={i}>{WEEK[h.weekday]} {h.start}–{h.end}</li>)}</ul>
          {pub.days_off.length > 0 && <p className="mt-2 text-xs text-muted">Away: {pub.days_off.join(", ")}</p>}
          <p className="mt-2 text-xs text-muted">Agree the exact time with the coach.</p>
        </section>
      )}

      {club && (
        <section className="rounded-2xl border border-grid bg-white p-4">
          <h2 className="mb-2 font-medium">Next 7 days at {club.name}</h2>
          <ul className="divide-y divide-grid text-sm">
            {days.map((d) => {
              const w = windows.filter((x) => x.day === d);
              return (
                <li key={d} className="flex items-start justify-between gap-3 py-2">
                  <span className="shrink-0 whitespace-nowrap text-muted">{formatInTimeZone(new Date(`${d}T12:00:00Z`), "UTC", "EEE d MMM")}</span>
                  <span className="flex flex-1 flex-wrap justify-end gap-1">
                    {w.length === 0 ? <span className="text-subtle">None</span> : w.map((x, i) => <span key={i} className="rounded-md bg-turf-soft px-2 py-0.5 text-turf">{x.start_time.slice(0, 5)}–{x.end_time.slice(0, 5)}</span>)}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-muted">Times the coach says they are free. Agree the exact session with them; court booking is separate.</p>
        </section>
      )}

      {club && request && <RequestLesson coachId={id} coachName={card.name ?? "The coach"} clubId={club.id} clubName={club.name} offerings={request.offerings}
        free={request.free} pending={request.pending} pendingWithCoach={request.pendingWithCoach} now={now} />}

      {myCoach !== id && <CoachReport coachId={id} name={card.name} />}

      {/* above the phone tab bar (TabBar: h-16 + 1px border + safe area; hidden from lg), which otherwise covers it */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-10 mx-auto max-w-md p-4 md:max-w-2xl lg:bottom-0 lg:max-w-[720px]">
        {waNum ? (
          <a href={`https://wa.me/${waNum}?text=${waText}`} target="_blank" rel="noreferrer" className="block rounded-xl bg-[#25D366] py-3.5 text-center font-semibold text-ink shadow-lg">Message on WhatsApp</a>
        ) : (
          <p className="rounded-xl border border-grid bg-white p-3 text-center text-sm text-muted">This coach has not shared a contact number yet.</p>
        )}
      </div>
    </main>
  );
}

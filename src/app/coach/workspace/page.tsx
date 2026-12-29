import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import { loadRefDataChecked as loadRefData, lessonSports } from "@/lib/refData";
import Workspace, { type WsData } from "./Workspace";
import CoachRequests from "./CoachRequests";
import { readRequests, type RpcClient } from "@/lib/lessonRequests";

export const metadata = { title: "Coach workspace · MatchSlot" };
const TABS = ["today", "calendar", "clients", "money", "profile"] as const;
export type Tab = (typeof TABS)[number];

/** 0159: the coach's workspace (Today, Calendar, Clients, Money, Profile). Every row is the coach's own (RLS); totals
 *  come from the server (coach_revenue); nothing is charged. */
export default async function CoachWorkspacePage({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "today";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/coach/workspace");
  const { data: coach } = loaded(await supabase.from("coaches").select("id, independent_at, blocked_at, active, sports").eq("profile_id", user.id).maybeSingle(), "your coach workspace");
  if (!coach) redirect("/coach/apply");
  const now = new Date();
  const back = new Date(now.getTime() - 30 * 864e5).toISOString(), ahead = new Date(now.getTime() + 60 * 864e5).toISOString();
  const month = now.toLocaleDateString("en-CA", { timeZone: "Asia/Beirut" }).slice(0, 7);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : `${month}-01`;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const [{ data: lessons }, { data: clients }, { data: offerings }, { data: quals }, { data: rules }, { data: excs }, { data: clubs }, { data: money }] = allLoaded(await Promise.all([
    supabase.from("lessons").select("id, kind, sport, during, capacity, place_club_id, place_text, booking_id, status, rev, note, lesson_participants(id, client_id, status, price_usd, paid_usd, paid_method, attended)")
      .eq("coach_id", coach.id).overlaps("during", `[${back},${ahead})`),
    supabase.from("coach_clients").select("id, name, phone, notes, profile_id, archived_at, link_code, link_expires_at").order("name"),
    supabase.from("coach_offerings").select("id, kind, sport, minutes, price_usd, capacity, active").eq("coach_id", coach.id).eq("active", true),
    supabase.from("coach_qualifications").select("id, title, issuer, year").eq("coach_id", coach.id),
    supabase.from("availability_rules").select("id, weekday, start_time, end_time").eq("coach_id", coach.id).is("club_id", null).order("weekday"),
    supabase.from("availability_exceptions").select("id, date, start_time, end_time, available").eq("coach_id", coach.id).is("club_id", null).gte("date", now.toISOString().slice(0, 10)).order("date"),
    supabase.from("clubs").select("id, name").eq("active", true).order("name"),
    supabase.rpc("coach_revenue", { p_from: from, p_to: to }),
  ]), "your coach workspace");
  const ref = await loadRefData(supabase);
  // 0163 (development): requests players sent this coach (Today only); none where the database has no request functions
  const reqs = tab === "today" ? await readRequests(supabase as unknown as RpcClient) : null;
  const data: WsData = {
    coachId: coach.id, coachSports: (coach.sports ?? []) as string[], blocked: !!coach.blocked_at, independent: !!coach.independent_at, lessons: (lessons ?? []) as WsData["lessons"],
    clients: (clients ?? []) as WsData["clients"], offerings: (offerings ?? []) as WsData["offerings"], quals: (quals ?? []) as WsData["quals"],
    rules: (rules ?? []) as WsData["rules"], excs: (excs ?? []) as WsData["excs"], clubs: (clubs ?? []) as WsData["clubs"],
    money: ((money ?? []) as WsData["money"][]).at(0) ?? null, from, to, now: now.getTime(),
    sports: lessonSports(ref.sports).filter((s: { code: string; active: boolean }) => s.code !== "other" && s.active).map((s: { code: string; name_en: string }) => ({ code: s.code, name: s.name_en })),
  };
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 p-5 pb-16 md:max-w-2xl lg:max-w-3xl">
      <Link href="/coach" className="inline-flex min-h-11 items-center text-sm text-muted sm:min-h-0">‹ Coach profile</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Coach workspace</h1>
      <nav aria-label="Workspace" className="flex flex-wrap gap-2">
        {TABS.map((t) => <Link key={t} href={`/coach/workspace?tab=${t}`} aria-current={t === tab ? "page" : undefined}
          className={`inline-flex min-h-10 items-center rounded-full border px-3 text-sm capitalize ${t === tab ? "chip-on" : "border-grid bg-white"}`}>{t}</Link>)}
      </nav>
      {data.blocked && <p role="alert" className="card p-3 text-sm">Your coach profile is blocked: you can read your records but not create lessons.</p>}
      {reqs && <CoachRequests rows={reqs.toMe} now={data.now} blocked={data.blocked} />}
      <Workspace tab={tab} d={data} />
    </main>
  );
}

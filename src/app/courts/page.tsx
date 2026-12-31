import { redirect } from "next/navigation";
import { playerGatePath } from "@/lib/playerGate";
import { createClient } from "@/lib/supabase/server";
import { loadRefDataChecked as loadRefData, courtSports } from "@/lib/refData";
import { todayIn } from "@/lib/time";
import CourtsDay from "./CourtsDay";
import { realOnlinePaymentReady } from "@/lib/payments/onlineReady";
import { fetchDayPage } from "./availability";
import type { SheetClub } from "./BookSheet";

/** Courts tab: one day, every club with its free start times. Public; reserving asks to sign in. */
export default async function CourtsPage({ searchParams }: { searchParams: Promise<{ date?: string; q?: string; at?: string; court?: string; dur?: string; club?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {   // signed in: the 18+ step; no name is asked to browse (Reserve asks for the name and contact phone)
    const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]);
    const gate = await playerGatePath(supabase, user.id, `/courts${q.size ? `?${q}` : ""}`, "the courts", { requireName: false });
    if (gate) redirect(gate);
  }
  const today = todayIn("Asia/Beirut");
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const back = sp.at && sp.court && !Number.isNaN(Date.parse(sp.at)) && /^[0-9a-f-]{36}$/i.test(sp.court);
  const [ref, first, resumeClub] = await Promise.all([
    loadRefData(supabase),
    // the first page of clubs (0129), or the old call's rows on a database before it
    fetchDayPage(supabase, { date, sport: null, gov: null, district: null, query: sp.q ?? "" }),
    // back from sign-in on a slot: that court's club, which may not be on the first page
    back ? supabase.from("courts").select("clubs(id, name, slug, slot_minutes, min_booking_minutes, max_booking_minutes, service_fee_usd, hold_minutes, cancel_cutoff_hours, timezone, is_demo)")
      .eq("id", sp.court!).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const rc = (resumeClub.data as { clubs: Record<string, unknown> | null } | null)?.clubs ?? null;
  const club: SheetClub | null = rc ? { id: String(rc.id), name: String(rc.name), slug: String(rc.slug), slot_minutes: Number(rc.slot_minutes), min_minutes: Number(rc.min_booking_minutes),
    max_minutes: Number(rc.max_booking_minutes), service_fee_usd: Number(rc.service_fee_usd), hold_minutes: Number(rc.hold_minutes), cancel_cutoff_hours: Number(rc.cancel_cutoff_hours), timezone: String(rc.timezone), is_demo: rc.is_demo === true } : null;
  const resume = back ? { at: sp.at!, court: sp.court!, dur: sp.dur ? Number(sp.dur) : null, club } : null;
  return <CourtsDay areas={ref.areas} sports={courtSports(ref.sports)} today={today} date={date} query={sp.q ?? ""} initial={first ?? []} initialError={!first} signedIn={!!user} resume={resume} realOnline={realOnlinePaymentReady()} />;
}

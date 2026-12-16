import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/time";
import { allLoaded, loaded } from "@/lib/load";
import PaymentsDashboard, { type Balance, type PaymentRow, type RefundRow, type Summary } from "@/components/PaymentsDashboard";
import WorkNav from "@/components/WorkNav";
import PortalShell, { Empty } from "@/components/club/PortalShell";
import { can, type MyClub } from "@/lib/club/portal";

export default async function StaffPayments({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ month?: string }> }) {
  const { slug } = await params;
  const { month: qMonth } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: club } = loaded(await supabase.from("clubs").select("id, name").eq("slug", slug).single(), "this club");
  if (!club) notFound();

  const month = qMonth && /^\d{4}-\d{2}$/.test(qMonth) ? qMonth : todayIn("Asia/Beirut").slice(0, 7)   /* WS6: the Beirut month, not the UTC one */;
  const [{ data: summary }, { data: refunds }, { data: rows }, { data: balances }] = allLoaded(await Promise.all([
    supabase.rpc("payments_summary", { p_month: `${month}-01` }),
    supabase.rpc("refunds_due"),
    supabase.rpc("payments_list", { p_club: club.id, p_month: `${month}-01` }),
    supabase.rpc("club_balances"),
  ]), "this club's payments");
  const mine = ((summary ?? []) as Summary[]).filter((s) => s.club_id === club.id);
  if (mine.length === 0) {
    // 15 Dec (0.9.0 acceptance): online payments (payouts, refunds, monthly money) are the owner's (0140; the database
    // answers a receptionist or a manager with nothing). Say so to a member, instead of "You are not staff".
    const { data: clubsMine } = await supabase.rpc("my_clubs");
    const myClubs = (clubsMine ?? []) as MyClub[];
    const member = myClubs.find((c) => c.slug === slug);
    if (member && !can(member.rank, "payments"))
      return <PortalShell club={member} clubs={myClubs} active="payments" title="Online payments"><Empty title="Online payments are for the club's owner" /></PortalShell>;
    return <main className="p-6">You are not staff at {club.name}.</main>;
  }

  return (
    <>
    <WorkNav area="staff" slug={slug} clubName={club.name} active="payments" />
    <PaymentsDashboard month={month} summary={mine} refunds={((refunds ?? []) as RefundRow[]).filter((r) => r.club_id === club.id)} rows={rows as PaymentRow[]} clubId={club.id} balances={((balances ?? []) as Balance[]).filter((b) => b.club_id === club.id)} isAdmin={false} backHref={`/staff/${slug}`} title={`${club.name} payments`} basePath={`/staff/${slug}/payments`} />
    </>
  );
}

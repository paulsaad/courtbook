import PortalShell from "@/components/club/PortalShell";
import { redirect } from "next/navigation";
import { portalContext } from "@/lib/club/portal";
import { viewerTag } from "@/lib/club/viewer";
import type { Customer } from "./actions";
import { CustomersView } from "./CustomersView";

const PAGE = 50;

/** The club's customers. The page itself shows the unsearched list (its page number is the only thing in the address);
 *  a search and a chosen customer are CustomersView's, in memory only (Paul's P2). */
export default async function CustomersPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; page?: string; c?: string; vp?: string }> }) {
  const { slug } = await params; const sp = await searchParams;
  // Paul's P2: a name, phone or customer never stays in the address; an old link carrying one opens the clean page
  if (sp.q !== undefined || sp.c !== undefined || sp.vp !== undefined) redirect(`/staff/${slug}/customers`);
  const { club, clubs, supabase, userId } = await portalContext(slug, "customers");
  const page = Math.min(Math.max(Number.parseInt(sp.page ?? "1", 10) || 1, 1), 1000);
  const { data, error } = await supabase.rpc("club_customers", { p_club: club.club_id, p_search: null, p_limit: PAGE, p_offset: (page - 1) * PAGE });
  return (
    <PortalShell club={club} clubs={clubs} active="customers" title="Customers" subtitle="People who booked at this club, in the app or at the desk">
      <CustomersView key={`${club.club_id}:${club.role}:${viewerTag(userId)}`} slug={slug} clubId={club.club_id} timezone={club.timezone} rank={club.rank} viewer={viewerTag(userId)}
        initial={(data ?? []) as Customer[]} initialPage={page} initialFailed={Boolean(error)} />
    </PortalShell>
  );
}

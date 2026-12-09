import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import { can, portalContext, ROLE_LABEL } from "@/lib/club/portal";

type Member = { profile_id: string; name: string | null; email: string | null };

/** Who can work at this club and what each responsibility may do (draft 0140; the database enforces it). */
export default async function TeamPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { club, clubs, supabase } = await portalContext(slug);
  if (!can(club.rank, "team")) return <PortalShell club={club} clubs={clubs} active="team" title="Team"><Empty title="The team is managed by managers and owners" /></PortalShell>;
  const [{ data, error }, roles] = await Promise.all([
    supabase.rpc("club_staff_list", { p_club: club.club_id }),
    supabase.from("club_staff").select("profile_id, role").eq("club_id", club.club_id),
  ]);
  const roleOf = new Map(((roles.data ?? []) as { profile_id: string; role: string }[]).map((r) => [r.profile_id, r.role]));
  const members = (data ?? []) as Member[];
  return (
    <PortalShell club={club} clubs={clubs} active="team" title="Team" subtitle="Who can open this club's workspace">
      {error ? <Problem what="the team" /> : (
        <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
          <Card title={`Members (${members.length})`}>
            <ul className="divide-y divide-grid">
              {members.map((m) => (
                <li key={m.profile_id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-turf-soft text-xs font-bold text-turf">{(m.name ?? "?").split(" ").map((x) => x[0]).slice(0, 2).join("")}</span>
                  <span className="min-w-0"><span className="block truncate font-medium">{m.name ?? "Unnamed"}</span><span className="block truncate text-muted">{m.email ?? ""}</span></span>
                  <span className="ml-auto rounded-full border border-grid px-2 py-0.5 text-xs font-semibold">{ROLE_LABEL[roleOf.get(m.profile_id) ?? ""] ?? "Staff"}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">Adding, removing and changing responsibilities uses the invitation and confirmation steps of draft 0140 (invite link → the person accepts → you confirm it is them). The screens for it are the next step; nothing here changes membership.</p>
          </Card>
          <Card title="What each responsibility can do (proposal)">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1 font-medium"></th><th className="font-medium">Reception</th><th className="font-medium">Manager</th><th className="font-medium">Owner</th></tr></thead>
              <tbody>
                {[["Calendar, walk-ins, moves, cancellations", 1, 1, 1], ["Customers and their phone numbers", 1, 1, 1], ["Record payments at the desk", 1, 1, 1],
                  ["Day money totals", 0, 1, 1], ["Usage reports", 0, 1, 1], ["Money reports", 0, "today, yesterday", "93 days"],
                  ["Courts, hours, prices, closures", 0, 1, 1], ["Team", 0, "view", 1], ["Refunds and corrections", 0, 0, 1]].map(([k, ...v]) => (
                  <tr key={String(k)} className="border-t border-grid/60"><td className="py-1.5 pr-2">{k}</td>{v.map((x, i) => <td key={i} className={x ? "text-turf" : "text-muted"}>{x === 1 ? "Yes" : x === 0 ? "-" : String(x)}</td>)}</tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">MatchSlot platform administrators are not club members: they use the separate admin area, and every access they make to a club is logged.</p>
          </Card>
        </div>
      )}
    </PortalShell>
  );
}

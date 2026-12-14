import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import { can, portalContext, ROLE_LABEL } from "@/lib/club/portal";
import { prettyDate } from "@/lib/time";
import { InviteDecision, InviteForm, MemberControls } from "./TeamForms";

type Member = { profile_id: string; name: string | null; email: string | null };
type Invitation = { id: string; role: string; note: string | null; created_at: string; expires_at: string;
  status: "pending" | "awaiting_confirmation" | "confirmed" | "revoked" | "expired"; accepted_name: string | null; accepted_contact: string | null; created_by_me: boolean };
const STATUS: Record<Invitation["status"], string> = { pending: "Link not used yet", awaiting_confirmation: "Accepted: confirm it is them", confirmed: "Confirmed", revoked: "Revoked", expired: "Expired" };

/** Team (draft 0140; the database enforces every rule shown here). Owners: invite managers and reception, change
 *  responsibilities, remove. Managers: invite and remove reception. Ownership moves only by a transfer that MatchSlot
 *  approves; the club always keeps an owner. Role rules are a draft (D-R1, not approved). */
export default async function TeamPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { club, clubs, supabase, userId } = await portalContext(slug);
  if (!can(club.rank, "team")) return <PortalShell club={club} clubs={clubs} active="team" title="Team"><Empty title="The team is managed by managers and owners" /></PortalShell>;
  const [{ data, error }, roles, inv] = await Promise.all([
    supabase.rpc("club_staff_list", { p_club: club.club_id }),
    supabase.from("club_staff").select("profile_id, role").eq("club_id", club.club_id),
    supabase.rpc("club_invitations_list", { p_club: club.club_id }),
  ]);
  const roleOf = new Map(((roles.data ?? []) as { profile_id: string; role: string }[]).map((r) => [r.profile_id, r.role]));
  const members = ((data ?? []) as Member[]).sort((a, b) => (rank(roleOf.get(b.profile_id)) - rank(roleOf.get(a.profile_id))) || (a.name ?? "").localeCompare(b.name ?? ""));
  const invitations = (inv.data ?? []) as Invitation[];
  const owner = club.rank >= 3;
  const inviteRoles = owner ? [{ value: "receptionist", label: "Reception" }, { value: "manager", label: "Manager" }] : [{ value: "receptionist", label: "Reception" }];
  const open = invitations.filter((i) => i.status === "pending" || i.status === "awaiting_confirmation");
  const past = invitations.filter((i) => !(i.status === "pending" || i.status === "awaiting_confirmation")).slice(0, 10);
  return (
    <PortalShell club={club} clubs={clubs} active="team" title="Team" subtitle="Who can open this club's workspace, and invitations">
      {error || roles.error ? <Problem what="the team" /> : (
        <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
          <div className="space-y-5">
            <Card title={`Members (${members.length})`}>
              <ul className="divide-y divide-grid">
                {members.map((m) => {
                  const r = roleOf.get(m.profile_id) ?? "";
                  const me = m.profile_id === userId;
                  const canRole = owner && !me && r !== "owner";
                  const canRemove = !me && r !== "owner" && (owner || (club.rank === 2 && r === "receptionist"));
                  return (
                    <li key={m.profile_id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-turf-soft text-xs font-bold text-turf">{(m.name ?? "?").split(" ").map((x) => x[0]).slice(0, 2).join("")}</span>
                      <span className="min-w-0"><span className="block truncate font-medium">{m.name ?? "Unnamed"}{me ? " (you)" : ""}</span><span className="block truncate text-muted">{m.email ?? ""}</span></span>
                      <span className="ml-auto rounded-full border border-grid px-2 py-0.5 text-xs font-semibold">{ROLE_LABEL[r] ?? "Staff"}</span>
                      <div className="w-full sm:w-auto"><MemberControls slug={slug} club={club.club_id} who={m.profile_id} name={m.name ?? "this person"} roleNow={r} canRole={canRole} canRemove={canRemove} /></div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-xs text-muted">The owner is changed only by an ownership transfer that MatchSlot approves; the club always keeps an owner.</p>
            </Card>
            <Card title="Invitations">
              {inv.error ? <Problem what="the invitations" /> : open.length === 0 ? <Empty title="No open invitations" /> : (
                <ul className="divide-y divide-grid">
                  {open.map((i) => (
                    <li key={i.id} className="space-y-2 py-3 text-sm" data-testid="invitation">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{i.note ?? "Invitation"}</span>
                        <span className="rounded-full border border-grid px-2 py-0.5 text-xs">{ROLE_LABEL[i.role] ?? i.role}</span>
                        <span className={`ml-auto text-xs ${i.status === "awaiting_confirmation" ? "font-semibold text-sand-deep" : "text-muted"}`}>{STATUS[i.status]}</span>
                      </div>
                      {i.status === "awaiting_confirmation"
                        ? <p className="text-muted">Accepted by <b className="text-ink">{i.accepted_name ?? "an account without a name"}</b>{i.accepted_contact ? ` (${i.accepted_contact})` : ""}. Is this the person you invited?</p>
                        : <p className="text-muted">Made {prettyDate(i.created_at.slice(0, 10))}; the link works until {prettyDate(i.expires_at.slice(0, 10))}.</p>}
                      <InviteDecision slug={slug} id={i.id} actions={i.status === "awaiting_confirmation" ? ["confirm", "refuse"] : ["revoke"]} />
                    </li>
                  ))}
                </ul>
              )}
              {past.length > 0 && (
                <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted">Recent ({past.length})</summary>
                  <ul className="mt-2 space-y-1">{past.map((i) => <li key={i.id} className="flex gap-2"><span>{i.note ?? "Invitation"}</span><span className="text-muted">· {ROLE_LABEL[i.role] ?? i.role} · {STATUS[i.status]}</span></li>)}</ul>
                </details>
              )}
            </Card>
          </div>
          <div className="space-y-5">
            <Card title="Invite someone">
              <InviteForm slug={slug} club={club.club_id} roles={inviteRoles} />
              <p className="mt-3 text-xs text-muted">How it works: you send the link yourself → they open it signed in → you confirm it is them. Until you confirm, they see nothing of the club.</p>
            </Card>
            <Card title="What each responsibility can do">
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="What each responsibility can do (scrolls sideways on narrow screens)">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-muted"><th className="py-1 font-medium"></th><th className="font-medium">Reception</th><th className="font-medium">Manager</th><th className="font-medium">Owner</th></tr></thead>
                <tbody>
                  {[["Calendar, walk-ins, moves, cancellations", 1, 1, 1], ["Customers and their phone numbers", 1, 1, 1], ["Record payments at the desk", 1, 1, 1],
                    ["Day money totals", 0, 1, 1], ["Usage reports", 0, 1, 1], ["Money reports (reading only)", 0, "93 days", "93 days"],
                    ["Courts, hours, prices, closures", 0, 1, 1], ["Invite and remove reception", 0, 1, 1], ["Invite managers, change responsibilities", 0, 0, 1], ["Refunds and corrections", 0, 0, 1]].map(([k, ...v]) => (
                    <tr key={String(k)} className="border-t border-grid/60"><td className="py-1.5 pr-2">{k}</td>{v.map((x, i) => <td key={i} className={x ? "text-turf" : "text-muted"}>{x === 1 ? "Yes" : x === 0 ? "-" : String(x)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
              </div>
            </Card>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
function rank(r: string | undefined) { return r === "owner" ? 3 : r === "manager" ? 2 : r === "receptionist" ? 1 : 0; }

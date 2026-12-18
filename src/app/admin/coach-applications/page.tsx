import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import WorkNav from "@/components/WorkNav";
import { COACH_STATUS_LABEL, type CoachAppStatus } from "@/lib/coaching";
import CoachDecision from "./CoachDecision";

export const metadata = { title: "Coach applications · MatchSlot admin" };

export type CoachAppRow = { id: string; status: CoachAppStatus; revision: number; reason: string | null; applicant: string; applicant_name: string | null;
  town: string | null; submitted_at: string; decided_at: string | null; club_listings: number;
  data: { sports: string[]; levels: string[]; bio: string | null; whatsapp: string; price_usd: number } };
const FILTERS = [{ key: "submitted", label: "To review" }, { key: "changes_requested", label: "Changes requested" },
  { key: "approved", label: "Approved" }, { key: "rejected", label: "Not approved" }, { key: "all", label: "All" }];
const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" }) : "");

/** 0159: MatchSlot's review of independent coach listings (admins only; the database refuses everyone else). */
export default async function AdminCoachApplications({ searchParams }: { searchParams: Promise<{ s?: string; open?: string }> }) {
  const { s, open } = await searchParams;
  const filter = FILTERS.some((f) => f.key === s) ? (s as string) : "submitted";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/coach-applications");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  const { data } = loaded(await supabase.rpc("admin_coach_applications", { p_status: open ? null : filter === "all" ? null : filter }), "the coach applications");
  let rows = (data ?? []) as CoachAppRow[];
  if (open) rows = rows.filter((r) => r.id === open);
  return (
    <>
      <WorkNav area="admin" active="coaches" />
      <main className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5 md:max-w-2xl lg:max-w-3xl xl:max-w-[1040px]">
        <Link href="/admin" className="text-sm text-muted lg:hidden">‹ Admin</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Coach applications</h1>
        <nav aria-label="Filter" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => <Link key={f.key} href={`/admin/coach-applications?s=${f.key}`} aria-current={!open && f.key === filter ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-full border px-3 text-sm ${!open && f.key === filter ? "chip-on" : "border-grid bg-white"}`}>{f.label}</Link>)}
        </nav>
        {rows.length === 0 ? <p className="card p-5 text-[15px] text-muted">Nothing here.</p> : (
          <ul className="flex flex-col gap-3" data-testid="admin-coach-applications">
            {rows.map((r) => (
              <li key={r.id} id={`coach-app-${r.id}`} className="card flex flex-col gap-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[16px] font-semibold">{r.applicant_name ?? "Unnamed"}</span>
                  <span className="rounded-full border border-grid px-2 py-0.5 text-xs font-semibold">{COACH_STATUS_LABEL[r.status]}</span>
                  {r.club_listings > 0 && <span className="rounded-full bg-sand/20 px-2 py-0.5 text-xs font-semibold">already listed at {r.club_listings} club{r.club_listings === 1 ? "" : "s"}</span>}
                </div>
                <p className="text-sm text-muted">{[r.data.sports.join(", "), r.data.levels.join(", "), r.town, `$${r.data.price_usd}/h`].filter(Boolean).join(" · ")} · sent {when(r.submitted_at)}</p>
                {r.data.bio && <p className="whitespace-pre-line text-sm">{r.data.bio}</p>}
                <p className="text-sm">WhatsApp: {r.data.whatsapp}</p>
                {r.reason && <p className="text-sm"><span className="text-muted">Last note: </span>{r.reason}</p>}
                {r.status === "submitted" && <CoachDecision id={r.id} revision={r.revision} />}
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}

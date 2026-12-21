import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import WorkNav from "@/components/WorkNav";
import { STATUS_LABEL, type ApplicationStatus } from "@/lib/clubApply";
import { notifyConfigured } from "@/lib/adminNotify";

export const metadata = { title: "Club applications · MatchSlot admin" };

type Row = { id: string; kind: string; status: ApplicationStatus; revision: number; club_name: string | null; country: string; town: string | null;
  applicant_name: string | null; submitted_at: string | null; decided_at: string | null; matches: number; notify_status: string | null; notify_error: string | null };
const FILTERS: { key: string; label: string }[] = [
  { key: "submitted", label: "To review" }, { key: "changes_requested", label: "Changes requested" },
  { key: "approved", label: "Approved" }, { key: "rejected", label: "Not approved" }, { key: "all", label: "All" },
];
const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" }) : "");

/** MatchSlot's review queue (Paul's brief WS5). Admins only (the database refuses everyone else too). Each row shows
 *  possible duplicates and whether the email to MatchSlot was delivered; undelivered email is shown, never hidden. */
export default async function AdminApplications({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s } = await searchParams;
  const filter = FILTERS.some((f) => f.key === s) ? (s as string) : "submitted";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/applications");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  const { data } = loaded(await supabase.rpc("admin_club_applications", { p_status: filter === "all" ? null : filter }), "the applications");
  const rows = (data ?? []) as Row[];
  const undelivered = rows.filter((r) => r.notify_status === "dead").length;
  return (
    <>
    <WorkNav area="admin" active="applications" />
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5 md:max-w-2xl lg:max-w-3xl xl:max-w-[1040px]">
      <Link href="/admin" className="text-sm text-muted lg:hidden">‹ Admin</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Club applications</h1>
      {!notifyConfigured() && <p role="status" className="rounded-xl border border-sand bg-sand/10 p-3 text-sm"><b>Email to MatchSlot is not set up on this site.</b> New applications wait here; nothing is emailed until the recipient and sender are configured.</p>}
      {undelivered > 0 && <p role="alert" className="rounded-xl border border-cedar/40 bg-cedar/5 p-3 text-sm text-cedar">{undelivered} notification email{undelivered === 1 ? "" : "s"} could not be delivered. Open the application to send again.</p>}
      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => <Link key={f.key} href={`/admin/applications?s=${f.key}`} aria-current={f.key === filter ? "page" : undefined}
          className={`inline-flex min-h-10 items-center rounded-full border px-3 text-sm ${f.key === filter ? "chip-on" : "border-grid bg-white"}`}>{f.label}</Link>)}
      </nav>
      {rows.length === 0 ? <p className="card p-5 text-[15px] text-muted">Nothing here.</p> : (
        <ul className="flex flex-col gap-2" data-testid="admin-applications">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/applications/${r.id}`} className="card flex flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:border-turf focus-visible:outline-2 focus-visible:outline-turf">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-semibold">{r.club_name ?? "Untitled"}{r.kind === "claim" && <span className="ms-2 text-sm font-normal text-muted">claim of an existing club</span>}</span>
                  <span className="block text-sm text-muted">{[r.applicant_name, r.town, r.country].filter(Boolean).join(" · ")} · sent {when(r.submitted_at)}</span>
                </span>
                {r.matches > 0 && <span className="rounded-full bg-sand/20 px-2 py-0.5 text-xs font-semibold text-sand-deep">{r.matches} possible duplicate{r.matches === 1 ? "" : "s"}</span>}
                {r.notify_status === "dead" && <span className="rounded-full bg-cedar px-2 py-0.5 text-xs font-semibold text-white">email not delivered</span>}
                <span className="rounded-full border border-grid px-2 py-0.5 text-xs font-semibold">{STATUS_LABEL[r.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
    </>
  );
}

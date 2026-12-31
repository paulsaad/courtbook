import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { STATUS_LABEL, missingLabels, statusText, type ApplicationStatus } from "@/lib/clubApply";
import WithdrawButton from "./WithdrawButton";

export const metadata = { title: "Your club applications · MatchSlot" };

type Row = { id: string; kind: string; status: ApplicationStatus; revision: number; club_name: string | null; country: string;
  created_at: string; submitted_at: string | null; decided_at: string | null; decision_reason: string | null; club_slug: string | null; missing: string | null; relationship?: string | null };

const pill: Record<ApplicationStatus, string> = {
  draft: "border border-grid text-muted", submitted: "bg-turf-soft text-turf", changes_requested: "bg-sand/20 text-sand-deep",
  approved: "bg-turf text-white", rejected: "border border-cedar/40 text-cedar", withdrawn: "border border-grid text-muted",
};
const when = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Beirut" }) : "");

/** The applicant's status page (Paul's brief WS3: "the applicant can track its status"). Only the person's own
 *  applications (my_club_applications); MatchSlot's reason is shown for a decision. */
export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/for-clubs/applications");
  const { data } = loaded(await supabase.rpc("my_club_applications"), "your applications");
  const rows = (data ?? []) as Row[];
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5 pt-8 pb-28 md:max-w-2xl lg:max-w-3xl lg:pt-14">
      <Link href="/for-clubs" className="text-sm text-muted">‹ For clubs</Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em]">Your club applications</h1>
        <Link href="/for-clubs/apply" className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-4 text-sm font-semibold text-turf">New application</Link>
      </div>
      {sent && <p role="status" className="rounded-2xl border border-turf-soft-2 bg-turf-soft p-4 text-[15px] text-turf">Sent. MatchSlot will check your application and the answer will appear here.</p>}
      {rows.length === 0 ? (
        <div className="card p-5 text-[15px]"><p>No applications yet.</p><Link href="/for-clubs/apply" className="mt-3 inline-block font-semibold text-turf underline">Register your club</Link></div>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.id} id={`application-${r.id}`} className="card flex scroll-mt-24 flex-col gap-2 p-4 target:ring-2 target:ring-turf" data-testid="application-row" data-status={r.status}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[17px] font-semibold">{r.club_name ?? "Untitled club"}{r.kind === "claim" && <span className="ms-2 text-sm font-normal text-muted">existing club</span>}</p>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${pill[r.status]}`}>{STATUS_LABEL[r.status]}</span>
              </div>
              <p className="text-sm text-muted">{statusText(r.status, r.relationship)}</p>
              {r.decision_reason && (r.status === "changes_requested" || r.status === "rejected" || r.status === "approved") && (
                <p className="rounded-xl bg-paper p-3 text-sm"><span className="font-semibold">MatchSlot: </span>{r.decision_reason}</p>
              )}
              {r.status === "draft" && r.missing && <p className="text-sm text-muted">Still to fill in: {missingLabels(r.missing).join(", ")}</p>}
              <p className="text-xs text-muted">{r.submitted_at ? `Sent ${when(r.submitted_at)}` : `Started ${when(r.created_at)}`}{r.decided_at ? ` · decided ${when(r.decided_at)}` : ""}</p>
              <div className="flex flex-wrap gap-2">
                {(r.status === "draft" || r.status === "changes_requested") && <Link href={`/for-clubs/apply?id=${r.id}`} className="inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">{r.status === "draft" ? "Continue" : "Edit and send again"}</Link>}
                {r.status === "approved" && r.club_slug && <Link href={`/staff/${r.club_slug}/setup`} className="inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">Set up your club</Link>}
                {(r.status === "draft" || r.status === "submitted" || r.status === "changes_requested") && <WithdrawButton id={r.id} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

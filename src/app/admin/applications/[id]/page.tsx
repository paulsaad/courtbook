import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import WorkNav from "@/components/WorkNav";
import { sportList } from "@/lib/labels";
import { COUNTRY_NAME, RELATIONSHIP_LABEL, STATUS_LABEL, VERIFICATION, type ApplicationStatus, type Relationship } from "@/lib/clubApply";
import DecisionPanel from "./DecisionPanel";

export const metadata = { title: "Club application · MatchSlot admin" };

type Match = { match_kind: string; ref: string; name: string; detail: string };
type Event = { at: string; actor_kind: string; action: string; revision: number | null; reason: string | null };
type Notice = { status: string; attempts: number; last_error: string | null; sent_at: string | null; next_attempt_at: string };
const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" }) : "-");
const ACTION: Record<string, string> = { created: "Started", updated: "Edited", submitted: "Sent to MatchSlot", withdrawn: "Withdrawn", changes_requested: "Changes requested",
  approved: "Approved", rejected: "Not approved", club_created: "Club created (unpublished)", owner_assigned: "Applicant made owner", notified: "Email to MatchSlot delivered",
  notify_failed: "Email to MatchSlot failed", erased: "Applicant's details erased (account deleted)", viewed: "Opened by an admin" };

/** One application for MatchSlot's decision (Paul's brief WS5). The email only links here: deciding always needs a
 *  signed-in admin on this page. Reading it is recorded by the database (verification details are personal data). */
export default async function AdminApplication({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/admin/applications/${id}`)}`);
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return <main className="p-6">Not found.</main>;
  const res = await supabase.rpc("admin_club_application", { p_id: id });
  if (res.error?.message === "not_found") return <main className="p-6">Not found.</main>;
  const { data } = loaded(res, "the application");
  const a = data as Record<string, unknown>;
  const s = (k: string) => (a[k] == null || a[k] === "" ? "-" : String(a[k]));
  const matches = (a.matches ?? []) as Match[];
  const events = (a.events ?? []) as Event[];
  const notices = (a.notifications ?? []) as Notice[];
  const method = VERIFICATION.find((m) => m.value === a.verification_method);
  const status = a.status as ApplicationStatus;
  const row = (k: string, v: React.ReactNode) => <div><dt className="text-muted">{k}</dt><dd className="break-words font-medium">{v}</dd></div>;
  return (
    <>
    <WorkNav area="admin" active="applications" />
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5 md:max-w-2xl lg:max-w-3xl xl:max-w-[1040px]">
      <Link href="/admin/applications" className="text-sm text-muted">‹ Club applications</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{s("club_name")}</h1>
        <span className="rounded-full border border-grid px-3 py-1 text-sm font-semibold">{STATUS_LABEL[status]} · revision {String(a.revision)}</span>
      </div>
      {a.kind === "claim" && <p className="rounded-xl border border-grid bg-paper p-3 text-sm">Claim of the existing club <Link className="font-semibold text-turf underline" href={`/admin/clubs/${s("target_club_slug")}`}>{s("target_club_slug")}</Link>{a.target_club_has_owner ? <b className="text-cedar">, it now has an owner; approval will be refused.</b> : " (no owner yet)."}</p>}
      {matches.length > 0 && (
        <section className="rounded-xl border border-sand bg-sand/10 p-4 text-sm" aria-labelledby="dup-h">
          <h2 id="dup-h" className="font-semibold">Possible duplicates</h2>
          <ul className="mt-2 list-disc pl-5">{matches.map((m) => <li key={m.match_kind + m.ref}>{m.match_kind === "application" ? <Link className="underline" href={`/admin/applications/${m.ref}`}>Application: {m.name}</Link> : `Club: ${m.name}`}, {m.detail}</li>)}</ul>
        </section>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          <section className="card p-4" aria-labelledby="c-h"><h2 id="c-h" className="mb-3 font-semibold">Club</h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {row("Country", COUNTRY_NAME[String(a.country)] ?? s("country"))}{row("Sports", sportList(a.sports as string[]) || "-")}
              {row("Town", s("town"))}{row("Address", s("address"))}
              {row("Map point", a.lat ? <a className="text-turf underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${a.lat},${a.lng}`}>{String(a.lat)}, {String(a.lng)}</a> : "-")}
              {row("Club phone", s("phone"))}{row("Club email", s("email"))}{row("Website", s("website"))}{row("Social", s("social"))}
              <div className="sm:col-span-2">{row("Description", s("description"))}</div>
            </dl>
          </section>
          <section className="card p-4" aria-labelledby="o-h"><h2 id="o-h" className="mb-3 font-semibold">Ownership verification</h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {row("Applicant", s("applicant_name"))}{row("Applicant phone", s("applicant_phone"))}
              {row("Account email", s("applicant_account_email"))}{row("Relationship", RELATIONSHIP_LABEL[a.relationship as Relationship] ?? "-")}
              {row("Method chosen", method?.label ?? "-")}{row("Code to look for", <span className="font-mono">{s("verification_code")}</span>)}
              <div className="sm:col-span-2">{row("Details", s("evidence"))}</div>
              <div className="sm:col-span-2">{row("Declaration", a.declaration_at ? `Given ${when(a.declaration_at as string)} (wording ${s("declaration_version")}): authority to act for the club, information accurate` : "Not given")}</div>
            </dl>
          </section>
          <section className="card p-4" aria-labelledby="h-h"><h2 id="h-h" className="mb-3 font-semibold">History</h2>
            <ol className="flex flex-col gap-2 text-sm">{events.map((e, i) => <li key={i}><span className="text-muted">{when(e.at)}</span> · {ACTION[e.action] ?? e.action}{e.revision ? ` (rev. ${e.revision})` : ""}{e.reason ? <span className="block text-muted">{e.reason}</span> : null}</li>)}</ol>
          </section>
        </div>
        <div className="flex flex-col gap-5">
          <DecisionPanel needsOwner={a.relationship === "authorized_manager"} id={id} status={status} revision={Number(a.revision)} isMine={a.applicant_is_me === true} clubSlug={(a.club_slug as string | null) ?? null}
            decisionReason={(a.decision_reason as string | null) ?? null} notices={notices} />
        </div>
      </div>
    </main>
    </>
  );
}

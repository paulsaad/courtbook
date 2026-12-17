import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import ReportsBoard, { type Report, type ReportState } from "./ReportsBoard";
import { isMissingFunction } from "@/lib/missingFunction";
import WorkNav from "@/components/WorkNav";

// M3-S moderation: reports from players, their evidence, and the three decisions (handled, dismissed,
// suspend). Every read and write is an admin_* function that checks is_admin() itself; the role check
// here only decides what the page says.
const STATUSES = ["open", "actioned", "dismissed"] as const;

export default async function AdminReports({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: q } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/reports");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "the reports");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;

  const status = (STATUSES as readonly string[]).includes(q ?? "") ? (q as (typeof STATUSES)[number]) : "open";
  // 0082: the 180-day retention rule runs on every visit (also on every new report, in the database), before anything is
  // shown. Before 0082 the function is missing; any other failure stops the page (W1): text past the rule is never shown.
  const retention = await supabase.rpc("clear_old_report_text", { p_days: 180 });
  if (!(retention.error && isMissingFunction(retention.error))) loaded(retention, "the reports");
  const { data, error } = await supabase.rpc("admin_reports", { p_status: status });
  // before migration 0074 the function does not exist: say so instead of failing
  const missing = !!error && (error.code === "PGRST202" || /admin_reports/.test(error.message ?? ""));
  const listed = (data ?? []) as Report[];
  // 0152: a club report is linked to the club's admin page by the report's own club id (admin_report_clubs), never by
  // reading its text. Before 0152 the function is missing and no link is shown; any other failure stops the page.
  const clubReports = listed.filter((r) => r.target_kind === "club").map((r) => r.id);
  const clubsRes = clubReports.length ? await supabase.rpc("admin_report_clubs", { p_reports: clubReports }) : null;
  const clubSlug = new Map(clubsRes && !(clubsRes.error && isMissingFunction(clubsRes.error))
    ? ((loaded(clubsRes, "the reports").data ?? []) as { report_id: string; club_slug: string }[]).map((x) => [x.report_id, x.club_slug] as const) : []);
  const reports = listed.map((r) => (r.target_kind === "club" ? { ...r, club_slug: clubSlug.get(r.id) ?? null } : r));
  // 0075: how many players blocked each reported player (moderator history); left out before 0075
  const ids = [...new Set(reports.map((r) => r.profile_id).filter((x): x is string => !!x))];
  const { data: blocks } = ids.length ? loaded(await supabase.rpc("admin_blocks_received", { p_profiles: ids }), "the reports") : { data: null };
  const blocksReceived = Object.fromEntries(((blocks ?? []) as { profile_id: string; blocks_received: number }[]).map((b) => [b.profile_id, b.blocks_received]));
  // 0082: legal hold, who handled it, history size; before 0082 the function is missing and those controls stay hidden
  const stateRes = reports.length ? await supabase.rpc("admin_report_state", { p_reports: reports.map((r) => r.id) }) : null;
  const state = !stateRes ? (missing ? null : {}) : stateRes.error && isMissingFunction(stateRes.error) ? null
    : Object.fromEntries(((loaded(stateRes, "the reports").data ?? []) as ReportState[]).map((x) => [x.report_id, x]));
  // player photo draft (#67, decision 4): the photo controls are offered only to a listed photo moderator (an admin
  // alone is not one); the database checks again on every call. Any error, or no photo schema: not offered.
  const photos = (await supabase.rpc("is_photo_moderator").then((r) => r, () => ({ data: null }))).data === true;
  return <><WorkNav area="admin" active="reports" /><ReportsBoard status={status} reports={reports} blocksReceived={blocksReceived} unavailable={missing} failed={!!error && !missing} state={state} photos={photos} /></>;
}

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import WorkNav from "@/components/WorkNav";
import DeletionsBoard, { type Deletion, type Progress, type Worker } from "./DeletionsBoard";
import HandoversPanel, { type Handover } from "./HandoversPanel";

// M2 (0086): closed accounts still being processed (app, website, or recorded from a support email), with their
// progress and the admin's Retry / Release. Both functions check is_admin() themselves; the role check here only
// decides what the page says.
export default async function AdminDeletions() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/deletions");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "the deletion requests");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  const [list, progress, worker, handovers] = await Promise.all([supabase.rpc("admin_account_deletions"), supabase.rpc("admin_deletion_progress"),
    supabase.rpc("admin_deletion_worker"), supabase.rpc("admin_ownership_handovers")]);
  // before migration 0086 the progress function does not exist: say so instead of failing
  const missing = !!progress.error && (progress.error.code === "PGRST202" || /admin_deletion_progress/.test(progress.error.message ?? ""));
  const failed = !!list.error || (!!progress.error && !missing);
  // 0151: club hand-overs. Before 0151 the function does not exist (nothing to show); any other failure is said, never hidden
  const hoMissing = !!handovers.error && (handovers.error.code === "PGRST202" || /admin_ownership_handovers/.test(handovers.error.message ?? ""));
  return <><WorkNav area="admin" active="deletions" />
    <HandoversPanel rows={handovers.error ? [] : ((handovers.data ?? []) as Handover[])} failed={!!handovers.error && !hoMissing} />
    <DeletionsBoard rows={(list.data ?? []) as Deletion[]} progress={(progress.data ?? []) as Progress[]}
      worker={worker.error ? null : (worker.data as Worker)} unavailable={missing} failed={failed} selfId={user.id} /></>;
}

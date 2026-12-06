import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { isMissingFunction } from "@/lib/missingFunction";
import WorkNav from "@/components/WorkNav";
import EscalatedNotices, { type Escalated } from "./EscalatedNotices";

// 0119 recovery (review 5 Dec, finding 1): booking and game notices that still could not be delivered after 10
// attempts. They keep being retried every hour; here an admin can retry one now, or close it with a reason once the
// player has been told another way. escalated_notices / retry_notice_now / resolve_notice check is_admin() themselves.
export default async function AdminNotices() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/notices");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "the notices");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  const res = await supabase.rpc("escalated_notices");
  const missing = !!res.error && isMissingFunction(res.error);
  const rows = missing ? [] : ((loaded(res, "the notices").data ?? []) as Escalated[]);
  return <><WorkNav area="admin" active="notices" /><EscalatedNotices initial={rows} unavailable={missing} /></>;
}

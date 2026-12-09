import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import WorkNav from "@/components/WorkNav";

// 0117 (#222): photos are screened automatically and published at once; there is no review queue and no approve or
// decline (those database functions are retired). Reported photos reach the admins in Activity and are removed from
// Reports (moderator_hide_player_photo, which keeps the evidence copy).
export default async function AdminPhotos() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/photos");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  return (
    <>
      <WorkNav area="admin" active="photos" />
      <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5">
        <Link href="/admin" className="text-sm text-muted">‹ Admin</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Photos</h1>
        <p>New profile photos are checked automatically and published at once. There is no queue to review.</p>
        <p className="text-muted">The automatic check catches nudity and graphic violence. It cannot recognise hateful symbols or political propaganda: those reach you as reports. Every admin is told in Activity when a photo is reported. Remove a photo from <Link href="/admin/reports" className="font-semibold text-turf">Reports</Link>.</p>
      </main>
    </>
  );
}

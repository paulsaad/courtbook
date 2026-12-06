import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { isMissingFunction } from "@/lib/missingFunction";
import WorkNav from "@/components/WorkNav";
import PhotoQueue, { type QueueItem } from "./PhotoQueue";

// 0111 photo pre-approval: new profile photos waiting for a photo moderator. Every read and decision is a database
// function that checks the moderator itself (is_photo_moderator: a listed, active admin; never their own photo); the
// checks here only decide what the page says.
export default async function AdminPhotos() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/photos");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  // before 0101/0111 the functions are missing: say so; any other failure stops the page (W1), never "nothing waiting"
  const modRes = await supabase.rpc("is_photo_moderator");
  const noSchema = !!modRes.error && isMissingFunction(modRes.error);
  const mod = noSchema ? { data: null } : loaded(modRes, "the photo queue");
  const res = mod.data === true ? await supabase.rpc("photo_review_queue") : null;
  const unavailable = noSchema || (!!res?.error && isMissingFunction(res.error));
  const items = res && !unavailable ? ((loaded(res, "the photo queue").data ?? []) as QueueItem[]) : [];
  return (
    <>
      <WorkNav area="admin" active="photos" />
      <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5">
        <Link href="/admin" className="text-sm text-muted">‹ Admin</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Photos to review</h1>
        {unavailable ? (
          <p className="text-muted">Photo review is not available on this server yet.</p>
        ) : mod.data !== true ? (
          <p className="text-muted">Only photo moderators can review photos. An admin is made one in the database (see docs/profile-photo/MODERATION.md).</p>
        ) : (
          <PhotoQueue items={items} />
        )}
      </main>
    </>
  );
}

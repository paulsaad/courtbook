import { createClient } from "@/lib/supabase/server";
import type { MyClub } from "@/lib/club/portal";
import { viewerTag } from "@/lib/club/viewer";

/** The signed-in person's CURRENT membership of the club named by the slug, read fresh from the database on every
 *  call (my_clubs), or null: signed out, not a member any more, or the read failed. For server actions, which must
 *  answer instead of redirecting. `viewer` is the account's opaque tag (viewerTag), `club.rank` its rank NOW. */
export async function memberOf(slug: string) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(String(slug ?? ""))) return null;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.rpc("my_clubs");
  if (error) return null;
  const club = ((data ?? []) as MyClub[]).find((c) => c.slug === slug);
  return club ? { supabase, userId: user.id, viewer: viewerTag(user.id), club } : null;
}

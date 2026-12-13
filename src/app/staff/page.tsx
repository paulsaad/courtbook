import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { ROLE_LABEL, type MyClub } from "@/lib/club/portal";
import { Wordmark } from "@/components/Brand";

// /staff → the clubs this account may manage (0.9.0: my_clubs, draft 0142). One club: straight to it (as in 0.8.0).
// Several: choose. A platform administrator (not a member) keeps 0.8.0's behaviour: the first active club's calendar.
// Every read goes through loaded(): a failed read is the error page, never "you work at no club" (W1).
export default async function StaffIndex() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/staff");
  const { data: profile } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (((profile?.roles as string[] | null) ?? []).includes("admin")) {
    const { data } = loaded(await supabase.from("clubs").select("slug").eq("active", true).order("name").limit(1), "the clubs");
    if (data?.[0]?.slug) redirect(`/staff/${data[0].slug}`);
  }
  const { data } = loaded(await supabase.rpc("my_clubs"), "your clubs");
  const clubs = (data ?? []) as MyClub[];
  if (clubs.length === 1) redirect(`/staff/${clubs[0].slug}/overview`);
  return (
    <main className="mx-auto max-w-xl p-6">
      <Wordmark size={22} />
      <h1 className="mt-6 text-2xl font-bold">Your clubs</h1>
      {clubs.length === 0 ? (
          <div className="mt-3 space-y-2 text-muted">
            <p>Your account is not staff at any club.</p>
            <p><Link href="/" className="underline">Back to MatchSlot</Link></p>
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {clubs.map((c) => (
              <li key={c.slug}>
                <Link href={`/staff/${c.slug}/overview`} className="flex items-center gap-3 rounded-2xl border border-grid bg-white p-4 hover:border-turf">
                  <span className="min-w-0"><span className="block truncate font-semibold">{c.name}</span><span className="text-sm text-muted">{ROLE_LABEL[c.role]}{c.published ? "" : " · not published"}</span></span>
                  <span aria-hidden className="ml-auto text-turf">›</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </main>
  );
}

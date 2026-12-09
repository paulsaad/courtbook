import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABEL, type MyClub } from "@/lib/club/portal";
import { Wordmark } from "@/components/Brand";

// /staff → the clubs this account may manage (0.9.0: my_clubs, draft 0142). One club: straight to its overview.
// Platform administrators are not club members: they are sent to the admin area, never into a club's workspace.
export default async function StaffIndex() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/staff");
  const [{ data, error }, { data: profile }] = await Promise.all([
    supabase.rpc("my_clubs"),
    supabase.from("profiles").select("roles").eq("id", user.id).single(),
  ]);
  const clubs = (data ?? []) as MyClub[];
  const isAdmin = ((profile?.roles as string[] | null) ?? []).includes("admin");
  if (!error && clubs.length === 1) redirect(`/staff/${clubs[0].slug}/overview`);
  return (
    <main className="mx-auto max-w-xl p-6">
      <Wordmark size={22} />
      <h1 className="mt-6 text-2xl font-bold">Your clubs</h1>
      {error ? <p role="alert" className="mt-3 text-danger">Couldn&apos;t load your clubs. Reload to try again.</p>
        : clubs.length === 0 ? (
          <div className="mt-3 space-y-2 text-muted">
            <p>Your account doesn&apos;t work at any club.</p>
            {isAdmin && <p><Link href="/admin" className="font-semibold text-turf underline">Go to MatchSlot admin</Link></p>}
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

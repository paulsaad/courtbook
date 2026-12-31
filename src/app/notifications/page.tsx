import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import ActivityList, { type Note } from "./ActivityList";

// The Bell's list (Paul, 5-6 Dec): every notice except chat messages (Messages has its own inbox, /messages).
// 0.8.0 read rules (plan §2.2 rule 3, §2.4): rendering this page marks NOTHING. Each unread row is marked, with the exact
// version shown, only once that row has been on screen for about a second (ActivityList, SeenZone): rows below the fold
// stay unread until scrolled into view.
export default async function NotificationsPage({ searchParams }: { searchParams?: Promise<{ show?: string }> }) {
  if ((await searchParams)?.show === "messages") redirect("/messages");   // the earlier Messages link (#284)
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/notifications");
  // 0119: the authoritative count first delivers this player's queued notices, so the list below includes them
  // (best effort: a failure here never stops the page; the scheduled run delivers them anyway)
  await supabase.rpc("unread_notice_count").then(() => undefined, () => undefined);
  const read = await supabase.from("notifications").select("id, kind, match_id, booking_id, application_id, coach_application_id, lesson_id, body, created_at, read_at, rev").eq("profile_id", user.id).not("kind", "in", "(match_message,lesson_message)").order("created_at", { ascending: false }).limit(50);
  const { data } = loaded(read, "your activity");
  const rows = (data ?? []) as Note[];
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5 pt-8 lg:py-12">
      <Link href="/profile" className="text-sm text-muted">‹ Profile</Link>
      <ActivityList initial={rows} userId={user.id} />
    </main>
  );
}

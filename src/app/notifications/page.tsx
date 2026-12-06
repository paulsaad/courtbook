import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import ActivityList, { type Note } from "./ActivityList";

// The Bell's list (Paul, 5-6 Dec): every notice except chat messages (Messages has its own inbox, /messages). Shown
// notices are marked read with the version shown (mark_notices_read_v, 0121): one refreshed in place since stays unread.
export default async function NotificationsPage({ searchParams }: { searchParams?: Promise<{ show?: string }> }) {
  if ((await searchParams)?.show === "messages") redirect("/messages");   // the earlier Messages link (#284)
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/notifications");
  // 0119: the authoritative count first delivers this player's queued notices, so the list below includes them
  // (best effort: a failure here never stops the page; the scheduled run delivers them anyway)
  await supabase.rpc("unread_notice_count").then(() => undefined, () => undefined);
  const read = await supabase.from("notifications").select("id, kind, match_id, booking_id, body, created_at, read_at, rev").eq("profile_id", user.id).neq("kind", "match_message").order("created_at", { ascending: false }).limit(50);
  const { data } = loaded(read, "your activity");
  const rows = (data ?? []) as Note[];
  const unread = rows.filter((r) => !r.read_at && Number.isInteger(r.rev)).map((r) => ({ id: r.id, rev: r.rev as number }));
  // best effort: a failure leaves them unread, and the next visit marks them
  if (unread.length) await supabase.rpc("mark_notices_read_v", { p_items: unread }).then(() => undefined, () => undefined);
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5 pt-8 lg:py-12">
      <Link href="/profile" className="text-sm text-muted">‹ Profile</Link>
      <ActivityList initial={rows} />
    </main>
  );
}

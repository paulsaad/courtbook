import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import ActivityList, { type Note } from "./ActivityList";

export default async function NotificationsPage({ searchParams }: { searchParams?: Promise<{ show?: string }> }) {
  // Two lists (Paul, 5 Dec): the Bell shows every notice except chat messages; Messages (?show=messages) shows chat messages
  const messages = (await searchParams)?.show === "messages";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(messages ? "/login?next=/notifications%3Fshow%3Dmessages" : "/login?next=/notifications");
  // 0119: the authoritative count first delivers this player's queued booking notices, so the list below includes them
  // (best effort: a failure here never stops the page; the scheduled run delivers them anyway)
  await supabase.rpc("unread_notice_count").then(() => undefined, () => undefined);
  const read = messages
    ? await supabase.from("notifications").select("id, kind, match_id, booking_id, body, created_at, read_at").eq("profile_id", user.id).eq("kind", "match_message").order("created_at", { ascending: false }).limit(50)
    : await supabase.from("notifications").select("id, kind, match_id, booking_id, body, created_at, read_at").eq("profile_id", user.id).neq("kind", "match_message").order("created_at", { ascending: false }).limit(50);
  const { data } = loaded(read, messages ? "your messages" : "your activity");
  const rows = (data ?? []) as Note[];
  if (rows.some((r) => !r.read_at)) await supabase.rpc("mark_notifications_read", { p_ids: rows.filter((r) => !r.read_at).map((r) => r.id) });
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5 pt-8 lg:py-12">
      <Link href="/profile" className="text-sm text-muted">‹ Profile</Link>
      <ActivityList initial={rows} title={messages ? "Messages" : "Notifications"} />
    </main>
  );
}

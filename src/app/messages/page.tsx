import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { isMissingFunction } from "@/lib/missingFunction";
import ConversationList, { type Conversation } from "./ConversationList";
import { CONVERSATION_PAGE as PAGE } from "@/lib/conversations";

// Messages (Paul, 6 Dec; the same as the app): every conversation the player may access (games they organise or were
// accepted in, not hidden), newest activity first, paginated without a cutoff (my_conversations, 0121). A row opens the
// game at its chat; the chat is marked read only when its end is seen there.
export default async function MessagesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/messages");
  const res = await supabase.rpc("my_conversations", { p_limit: PAGE, p_before_at: null, p_before_match: null });
  const missing = !!res.error && isMissingFunction(res.error);
  const rows = missing ? [] : ((loaded(res, "your messages").data ?? []) as Conversation[]);
  // 0160: lesson chats, labelled "Lesson" (a stage without them answers "missing function": nothing is shown)
  const lres = await supabase.rpc("my_lesson_chats");
  const lessons = lres.error ? [] : ((lres.data ?? []) as { lesson_id: string; starts_at: string; sport: string; coach_name: string | null; am_coach: boolean; last_at: string | null; last_body: string | null; unread: number }[])
    .filter((l) => l.last_at);
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5 pt-8 lg:py-12">
      <Link href="/" className="text-sm text-muted">‹ Home</Link>
      <h1 className="text-[28px] font-bold tracking-[-0.02em] lg:text-[36px]">Messages</h1>
      {lessons.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Lesson chats" data-testid="lesson-chats">
          {lessons.map((l) => (
            <li key={l.lesson_id}>
              <Link href={`/lessons/${l.lesson_id}`} className="card flex items-center gap-3 p-4 hover:border-turf">
                <span className="rounded-full bg-turf-soft px-2 py-0.5 text-xs font-semibold text-turf">Lesson</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{l.am_coach ? "Your lesson" : `Lesson with ${l.coach_name ?? "your coach"}`} · {new Date(l.starts_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Beirut" })}</span>
                  {l.last_body && <span className="block truncate text-sm text-muted">{l.last_body}</span>}
                </span>
                {l.unread > 0 && <span className="rounded-full bg-turf px-2 py-0.5 text-xs font-bold text-white" aria-label={`${l.unread} unread`}>{l.unread > 99 ? "99+" : l.unread}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ConversationList initial={rows} unavailable={missing} />
    </main>
  );
}

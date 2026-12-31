import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { isMalformedId } from "@/lib/ids";
import LessonChat, { type ChatMessage } from "./LessonChat";

export const metadata = { title: "Lesson chat · MatchSlot" };

/** 0160: one chat per lesson, for its coach and the participants still in it (the database decides membership). */
export default async function LessonChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/lessons/${id}`);
  const chats = await supabase.rpc("my_lesson_chats");
  const { data } = loaded(chats, "your lesson chats");
  const chat = ((data ?? []) as { lesson_id: string; starts_at: string; sport: string; coach_name: string | null; am_coach: boolean; open: boolean }[]).find((c) => c.lesson_id === id);
  if (!chat) notFound();
  const msgs = await supabase.rpc("lesson_chat_messages", { p_lesson: id, p_after: 0, p_limit: 200 });
  if (isMalformedId(msgs.error)) notFound();
  const { data: rows } = loaded(msgs, "this lesson chat");
  const { data: photos } = loaded(await supabase.rpc("lesson_photo_versions", { p_lesson: id }), "this lesson chat");
  const start = new Date(chat.starts_at);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-3 p-5 pb-16 md:max-w-2xl lg:max-w-[720px]">
      <Link href={chat.am_coach ? "/coach/workspace?tab=calendar" : "/lessons"} className="inline-flex min-h-11 items-center text-sm text-muted sm:min-h-0">‹ {chat.am_coach ? "Workspace" : "My lessons"}</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Lesson chat</h1>
      <p className="-mt-2 text-sm text-muted">{start.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" })}{chat.coach_name && !chat.am_coach ? ` · with ${chat.coach_name}` : ""}</p>
      <LessonChat lessonId={id} open={chat.open} initial={(rows ?? []) as ChatMessage[]}
        photos={Object.fromEntries(((photos ?? []) as { profile_id: string; version: number }[]).map((p) => [p.profile_id, p.version]))} />
    </main>
  );
}

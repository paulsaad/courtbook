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
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5 pt-8 lg:py-12">
      <Link href="/" className="text-sm text-muted">‹ Home</Link>
      <h1 className="text-[28px] font-bold tracking-[-0.02em] lg:text-[36px]">Messages</h1>
      <ConversationList initial={rows} unavailable={missing} />
    </main>
  );
}

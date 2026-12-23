import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import MyLessons, { type MyLesson } from "./MyLessons";
import MyRequests from "./MyRequests";
import { readRequests, type RpcClient } from "@/lib/lessonRequests";

export const metadata = { title: "My lessons · MatchSlot" };

/** 0159: the player's lessons with their coaches (own price and payment only), and linking to a coach by code. */
export default async function LessonsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/lessons");
  const { data } = loaded(await supabase.rpc("my_lessons", {}), "your lessons");
  // 0163 (development): my lesson requests; none shown where the database has no request functions
  const reqs = await readRequests(supabase as unknown as RpcClient);
  const now = new Date().getTime();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 p-5 pb-16 md:max-w-2xl lg:max-w-[720px]">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-muted sm:min-h-0">‹ Home</Link>
      <h1 className="text-2xl font-semibold tracking-tight">My lessons</h1>
      {reqs && <MyRequests rows={reqs.mine} now={now} />}
      <MyLessons rows={(data ?? []) as MyLesson[]} now={now} />
    </main>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { loadRefDataChecked as loadRefData, lessonSports } from "@/lib/refData";
import CoachApplyForm, { type MyApplication } from "./CoachApplyForm";

export const metadata = { title: "Coach listing · MatchSlot" };

/** 0159: apply to be listed as an independent coach (MatchSlot reviews it). Existing coaches start from their profile. */
export default async function CoachApplyPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/coach/apply");
  const { data } = loaded(await supabase.rpc("my_coach_application"), "your coach application");
  const ref = await loadRefData(supabase);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5 pb-16 md:max-w-2xl lg:max-w-[720px]">
      <Link href="/coach" className="inline-flex min-h-11 items-center text-sm text-muted sm:min-h-0">‹ Coach</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Coach listing</h1>
      <CoachApplyForm mine={(data ?? {}) as MyApplication} areas={ref.areas} sports={lessonSports(ref.sports).filter((s: { code: string; active: boolean }) => s.code !== "other" && s.active)} />
    </main>
  );
}

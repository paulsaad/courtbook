import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { senderConfigured, sendDueDecisionEmails, smtpMailer } from "@/lib/adminNotify";
import { siteOrigin } from "@/lib/siteOrigin";
import { accountOpen, accountRefusal } from "@/lib/supabase/accountOpen";

/**
 * 0154 (Paul, 17 Dec): right after MatchSlot decides a club application, the review page asks for the applicant's email
 * to be sent at once instead of waiting for the 15-minute run. Platform admins only. It sends whatever decision emails are
 * due (at most 3), with the same leases as the scheduled run, so a repeated call never sends an email twice. Counts only.
 * Best effort: a failure here is retried by the schedule (deletion retry route).
 */
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const state = await accountOpen(user.id);
  if (state !== "open") { const r = accountRefusal(state); return NextResponse.json({ error: r.error }, { status: r.status }); }   // 28 Dec
  const { data: me } = await supabase.from("profiles").select("roles").eq("id", user.id).single();
  if (!(me?.roles as string[] | undefined)?.includes("admin")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!senderConfigured()) return NextResponse.json({ sent: 0, reason: "not_configured" });
  const { createAdminClient } = await import("@/lib/supabase/admin");
  try {
    const r = await sendDueDecisionEmails(createAdminClient({ timeoutMs: 8_000 }) as never, await smtpMailer(),
      { site: siteOrigin(process.env.SITE_URL) as string, limit: 3, until: Date.now() + 7_000 });
    return NextResponse.json(r ?? { sent: 0, reason: "not_available" });
  } catch {
    return NextResponse.json({ sent: 0, reason: "failed" });
  }
}

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { notifyConfigured, notifyRecipient, sendDueApplicationEmails, smtpMailer } from "@/lib/adminNotify";
import { siteOrigin } from "@/lib/siteOrigin";
import { accountOpen, accountRefusal } from "@/lib/supabase/accountOpen";

/**
 * 0150 (Paul's brief WS5): right after a person submits a club application, the page asks for the email to MatchSlot
 * to be sent at once instead of waiting for the 15-minute run. Signed-in callers only, and only when the caller has an
 * application submitted in the last 10 minutes; it sends whatever is due (at most 3), using the same leases as the
 * scheduled run, so a repeated call never sends an email twice. Answers counts only. Best effort: a failure here is
 * retried by the schedule.
 */
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const state = await accountOpen(user.id);
  if (state !== "open") { const r = accountRefusal(state); return NextResponse.json({ error: r.error }, { status: r.status }); }   // 28 Dec
  if (!notifyConfigured()) return NextResponse.json({ sent: 0, reason: "not_configured" });
  const { data } = await supabase.rpc("my_club_applications");
  const recent = ((data ?? []) as { status: string; submitted_at: string | null }[])
    .some((a) => a.status === "submitted" && a.submitted_at && Date.now() - new Date(a.submitted_at).getTime() < 10 * 60_000);
  if (!recent) return NextResponse.json({ sent: 0 });
  const { createAdminClient } = await import("@/lib/supabase/admin");
  try {
    const r = await sendDueApplicationEmails(createAdminClient({ timeoutMs: 8_000 }) as never, await smtpMailer(),
      { to: notifyRecipient() as string, site: siteOrigin(process.env.SITE_URL) as string, limit: 3, until: Date.now() + 7_000 });
    return NextResponse.json(r);
  } catch {
    return NextResponse.json({ sent: 0, reason: "failed" });
  }
}

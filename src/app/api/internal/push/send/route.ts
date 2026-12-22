import { arabicOffered } from "@/lib/i18n/serverText";
import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/deletion/request";
import { tickTokenMatches } from "@/lib/push/tickToken";
import { report } from "@/lib/report";
import { runPushSender, type PushDb } from "@/lib/push/sender";
import type { Post } from "@/lib/push/expo";
import { finishPushCheckIn, runHealthy, startPushCheckIn } from "@/lib/push/monitor";

/**
 * 0124: the push sender (plan §3.6). GET with Authorization: Bearer CRON_SECRET, or (0158) the short-lived HMAC token the
 * database's tick sends instead of the secret (src/lib/push/tickToken.ts), called once a minute by the
 * DATABASE's schedule (0157: pg_cron job 'matchslot-push-send' -> push_send_tick() -> pg_net), which calls only while the
 * database's push_delivery is 'on' and Vault holds push_send_url and push_cron_secret (the same value as CRON_SECRET).
 * Not in vercel.json: Vercel's per-minute schedules need a paid plan (docs/notifications/PUSH-SENDER.md).
 * Inert unless ALL of: PUSH_ENABLED = "1", EXPO_ACCESS_TOKEN, and the push_sender database credential are set. Answers
 * counts only; never a token, an id or a payload.
 * Monitoring (0.9.0): once enabled, every run sends Sentry cron check-ins (src/lib/push/monitor.ts); a scheduler that
 * stops calling this route shows up as a missed check-in. Disabled, nothing is sent.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const header = request.headers.get("authorization");
  let auth = bearerMatches(header, process.env.CRON_SECRET);
  // 0158: the database's tick sends a short-lived HMAC token (src/lib/push/tickToken.ts), never the secret itself
  if (auth === "no" && tickTokenMatches(header, process.env.CRON_SECRET, Math.floor(Date.now() / 1000)) === "ok") auth = "ok";
  if (auth === "unset") return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (auth === "no") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (process.env.PUSH_ENABLED !== "1") return NextResponse.json({ skipped: "disabled" });
  // enabled: from here on the run is monitored (missed check-ins = the scheduler stopped)
  const startedAt = Date.now();
  const checkIn = startPushCheckIn();
  const expoToken = process.env.EXPO_ACCESS_TOKEN;
  const { createPushSenderClient } = await import("@/lib/push/client");
  const db = createPushSenderClient(10_000);
  if (!expoToken || !db) {
    await finishPushCheckIn(checkIn, false, startedAt);
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const post: Post = async (url, body, signal) => {
    const res = await fetch(url, {
      method: "POST", signal,
      headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${expoToken}` },
      body: JSON.stringify(body),
    });
    let json: unknown = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json };
  };
  let failures = 0;
  try {
    const run = await runPushSender(db as unknown as PushDb, post, (key, code) => { if (key === "pushRunFailed") failures++; return report(key, "push", { code }); }, { arabic: arabicOffered() });
    await finishPushCheckIn(checkIn, runHealthy(run, failures), startedAt);
    return NextResponse.json(run);
  } catch (e) {
    await finishPushCheckIn(checkIn, false, startedAt);
    throw e;
  }
}

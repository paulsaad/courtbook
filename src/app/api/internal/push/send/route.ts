import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/deletion/request";
import { report } from "@/lib/report";
import { runPushSender, type PushDb } from "@/lib/push/sender";
import type { Post } from "@/lib/push/expo";

/**
 * 0124: the push sender (plan §3.6). GET with Authorization: Bearer CRON_SECRET, by a schedule that is NOT in
 * vercel.json yet: adding the one-minute schedule is part of push activation (docs/notifications/PUSH-SENDER.md).
 * Inert unless ALL of: PUSH_ENABLED = "1", EXPO_ACCESS_TOKEN, and the push_sender database credential are set. Answers
 * counts only; never a token, an id or a payload.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET);
  if (auth === "unset") return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (auth === "no") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (process.env.PUSH_ENABLED !== "1") return NextResponse.json({ skipped: "disabled" });
  const expoToken = process.env.EXPO_ACCESS_TOKEN;
  const { createPushSenderClient } = await import("@/lib/push/client");
  const db = createPushSenderClient(10_000);
  if (!expoToken || !db) return NextResponse.json({ error: "not_configured" }, { status: 503 });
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
  const run = await runPushSender(db as unknown as PushDb, post, (key, code) => report(key, "push", { code }));
  return NextResponse.json(run);
}

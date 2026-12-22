import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { createAdminClient } from "@/lib/supabase/admin";
import { bearerMatches } from "@/lib/deletion/request";
import { siteOrigin } from "@/lib/siteOrigin";
import { arabicOffered, asLang, type Lang } from "@/lib/i18n/serverText";
import { emailFor, type PendingNotice } from "@/lib/notifyEmail";

/**
 * Email fan-out for in-app notifications (W2b; NOT active: needs its secret, SMTP settings and SITE_URL).
 *
 * Who may call it: only a server-side trigger holding NOTIFY_WEBHOOK_SECRET ("Authorization: Bearer <secret>"), compared
 * in constant time; no secret, or one shorter than 32 characters, means nobody (503). A signed-in user is NOT enough:
 * the route uses the server key to send other people's pending notifications, so a browser must never be able to start
 * it (the website no longer calls it).
 *
 * What it sends: up to 20 rows the database marks as pending for opted-in recipients; each sent row is marked emailed,
 * a failed one stays pending for the next call. Links use SITE_URL (the configured CourtBook address), never the
 * address the request arrived on. Uses Gmail SMTP (GMAIL_USER / GMAIL_APP_PASSWORD) until a domain + Resend exist.
 * A chat notice is emailed without any chat text: its email is built without reading the stored body (H4; emailFor).
 */
export async function POST(request: Request) {
  const auth = bearerMatches(request.headers.get("authorization"), process.env.NOTIFY_WEBHOOK_SECRET);
  if (auth === "unset") return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (auth === "no") return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const smtpUser = process.env.GMAIL_USER, smtpPass = process.env.GMAIL_APP_PASSWORD;
  if (!smtpUser || !smtpPass) return NextResponse.json({ sent: 0, reason: "email not configured" });

  const site = siteOrigin(process.env.SITE_URL);
  if (!site) return NextResponse.json({ error: "site_url_not_configured" }, { status: 503 });

  const admin = createAdminClient();
  const { data: rows } = await admin.rpc("claim_notifications_to_email", { p_limit: 20 });
  const list = (rows ?? []) as PendingNotice[];
  if (list.length === 0) return NextResponse.json({ sent: 0 });

  // draft 0169: the language each person chose, asked only where this server offers Arabic; any failure (a server
  // without 0169, a network error) leaves every e-mail in English
  const langs = new Map<string, Lang>();
  if (arabicOffered()) {
    try {
      const { data, error } = await admin.rpc("notice_languages", { p_ids: list.map((n) => n.id) });
      if (!error) for (const r of (data ?? []) as { id: string; language: unknown }[]) { const l = asLang(r.language); if (l) langs.set(r.id, l); }
    } catch { /* English */ }
  }
  const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: smtpUser, pass: smtpPass } });
  const done: string[] = [];
  for (const n of list) {
    try {
      const { subject, text } = emailFor(n, site, langs.get(n.id) ?? null);
      await transport.sendMail({ from: `MatchSlot <${smtpUser}>`, to: n.email, subject, text });
      done.push(n.id);
    } catch {
      // left unmarked: the next call retries it
    }
  }
  if (done.length) await admin.rpc("mark_notifications_emailed", { p_ids: done });
  return NextResponse.json({ sent: done.length });
}

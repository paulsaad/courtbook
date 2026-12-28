import { NextResponse } from "next/server";
import { playerFromBearer } from "@/lib/supabase/bearer";
import { appleCaptureDeps, appleTokenSetup } from "@/lib/apple/routeDeps";
import { captureToken } from "@/lib/apple/storedTokens";
import { report } from "@/lib/report";

/**
 * 0112 (draft, OFF): the app on iOS, right after an Apple sign-in or connection, sends the fresh authorization code so
 * the server can keep the Apple refresh token (encrypted) for revocation when the account is deleted from ANY platform.
 * POST { authorizationCode } with the app's bearer token (never a cookie: no other site can call this).
 *
 * The account is the bearer's. The code is exchanged and the id token verified (signature, issuer, audience); the
 * token is stored only if its Apple user id is already linked to THIS account, otherwise nothing is stored (403).
 * The answer never contains a token or a code. A failure here never affects the sign-in: the app ignores it.
 *
 * Answers: 200 { stored: true } · 200 { stored: false, reason } · 4xx/5xx { error }. Off: 503 not_configured.
 * Paused by forward recovery (supabase/recovery/0112_pause_capture.sql): 503 capture_paused, not alerted.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function POST(request: Request) {
  const headers = { "cache-control": "no-store" };
  const setup = appleTokenSetup();
  if (!setup) return NextResponse.json({ error: "not_configured" }, { status: 503, headers });
  const who = await playerFromBearer(request, { deletionFlow: true });
  if (!who) return NextResponse.json({ error: "not_authenticated" }, { status: 401, headers });
  let body: unknown = null;
  try { body = await request.json(); } catch { /* bad JSON → bad_request */ }
  const code = body && typeof body === "object" ? (body as Record<string, unknown>).authorizationCode : undefined;

  // 19 Dec: optional { client: "<the app's bundle id>" }; checked against the configured identifiers (routeDeps)
  const client = body && typeof body === "object" ? (body as Record<string, unknown>).client : undefined;
  const out = await captureToken(code, appleCaptureDeps(setup, who, undefined, client), AbortSignal.timeout(15_000)).catch(() => ({ ok: false, status: 500, code: "failed" }) as const);
  if (out.ok) return NextResponse.json(out.stored ? { stored: true } : { stored: false, reason: out.reason }, { headers });
  if ((out.status >= 500 && out.code !== "capture_paused") || out.code === "wrong_apple_account" || out.code === "identity_rejected") {
    await report("appleTokenNotStored", "account", { code: out.code });
  }
  return NextResponse.json({ error: out.code }, { status: out.status, headers });
}

import { NextResponse } from "next/server";
import { deletionCaller } from "@/lib/deletion/codeCaller";
import { codeKeyFromEnv, codeMac, newCode, newNonce, toBytea } from "@/lib/deletion/code";
import { codeMailerFromEnv, codeMailSender, deletionCodeEmail } from "@/lib/deletion/codeMail";
import { isAppleRelay, relaySenderReady } from "@/lib/deletion/relay";
import { report } from "@/lib/report";

/**
 * POST /api/account/deletion-code (draft 0172): send a dedicated code to confirm closing the caller's own account.
 * Website (cookie, same-site JSON) or app (Bearer). No body is read: the account, its address and its session come
 * from the verified session only.
 *   200 {sent: true, expires_in_s: 600} | 401 signed_out/no_session | 403 cross_site | 409 already_closing | 429 too_many |
 *   422 no_email | 502 send_failed (the code is voided) | 503 unavailable (no key or no sender: fail closed)
 *   409 relay_not_ready {apple: true}: the account's address is at Apple's private relay and the sender is not yet a
 *       confirmed Apple relay source (relay.ts); nothing is stored or sent, and no attempt is counted. The app offers
 *       the Apple confirmation (iOS, /api/account/apple-delete) or explains how to reach support (26 Dec)
 * The code is never logged or returned; only its MAC reaches the database.
 */
export const dynamic = "force-dynamic";
/** The code's life, as 0172 deletion_code_begin sets it (now() + 10 minutes); the app counts down from this. */
const CODE_LIFE_S = 600;

export async function POST(request: Request) {
  const who = await deletionCaller(request);
  if (!who.ok) return NextResponse.json({ reason: who.reason }, { status: who.reason === "cross_site" ? 403 : 401 });
  const { caller } = who;
  const key = codeKeyFromEnv(); const send = codeMailerFromEnv();
  if (!key || !send) return NextResponse.json({ reason: "unavailable" }, { status: 503 });
  if (!caller.email) return NextResponse.json({ reason: "no_email" }, { status: 422 });
  if (isAppleRelay(caller.email) && !relaySenderReady(codeMailSender())) {
    await report("deletionRelayNotReady", "account", { code: "relay" });
    // the fallback that never needs this e-mail: the 24-hour request (request_account_deletion), or Apple on iOS
    return NextResponse.json({ reason: "relay_not_ready", apple: true, fallback: "request_24h" }, { status: 409 });
  }

  const code = newCode(), nonce = newNonce();
  const begun = await caller.db.rpc("deletion_code_begin", {
    p_nonce: toBytea(nonce), p_mac: toBytea(codeMac(key.key, caller.userId, caller.sessionId, nonce, code)), p_key: key.id,
  });
  if (begun.error) { await report("deletionCodeFailed", "account", { code: `begin:${begun.error.code ?? "?"}` }); return NextResponse.json({ reason: "failed" }, { status: 500 }); }
  if (begun.data === "too_many") return NextResponse.json({ reason: "too_many" }, { status: 429 });
  if (begun.data === "already_closing") return NextResponse.json({ reason: "already_closing" }, { status: 409 });
  if (begun.data === "no_session") return NextResponse.json({ reason: "no_session" }, { status: 401 });
  if (begun.data !== "ok") return NextResponse.json({ reason: "failed" }, { status: 500 });

  try {
    await send(caller.email, deletionCodeEmail(caller.email, code));
  } catch {
    await caller.db.rpc("deletion_code_void", { p_nonce: toBytea(nonce) });
    await report("deletionCodeFailed", "account", { code: "send" });
    return NextResponse.json({ reason: "send_failed" }, { status: 502 });
  }
  return NextResponse.json({ sent: true, expires_in_s: CODE_LIFE_S });
}

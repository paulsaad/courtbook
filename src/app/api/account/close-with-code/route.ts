import { NextResponse } from "next/server";
import { deletionCaller } from "@/lib/deletion/codeCaller";
import { codeKeyFromEnv, codeMac, fromBytea, isCode, toBytea } from "@/lib/deletion/code";
import { jsonBody } from "@/lib/deletion/request";
import { processDeletion, serviceDeps, dbCode } from "@/lib/deletion/pipeline";
import { revokeAllSessions } from "@/lib/signOutAll";
import { report } from "@/lib/report";

/**
 * POST /api/account/close-with-code {code: "123456"} (draft 0172): close the caller's own account with the code from
 * the deletion e-mail. The database checks the code (account, session, purpose, expiry, use, attempts) and closes the
 * account in ONE transaction (close_my_account_with_code), as the caller: auth.uid() and the session come from the
 * verified token. The rest of the deletion then runs as after the existing closing (src/app/api/account/close).
 *   200 {closed: true, appleLinked, appleRevoked, handovers} | 200 {closed: true, already: true} (a retry after a lost
 *   answer, same session). appleLinked && !appleRevoked: the page or app shows the approved "Stop Using" text (26 Dec;
 *   0112 revokes a stored token in processDeletion, so a token captured on iOS is revoked whatever the platform)
 *   422 {reason: code_wrong (+left) | code_expired | code_locked | code_used | no_code | bad_code}
 *   409 {reason: staff_role | admin_role | processing_unavailable} | 401 | 403 | 503 unavailable (no key)
 */
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const REFUSED = new Set(["staff_role", "admin_role", "processing_unavailable"]);

export async function POST(request: Request) {
  const who = await deletionCaller(request);
  if (!who.ok) return NextResponse.json({ reason: who.reason }, { status: who.reason === "cross_site" ? 403 : 401 });
  const { caller } = who;
  const body = await jsonBody(request);
  if (!isCode(body?.code)) return NextResponse.json({ reason: "bad_code" }, { status: 422 });
  const key = codeKeyFromEnv();
  if (!key) return NextResponse.json({ reason: "unavailable" }, { status: 503 });

  const n = await caller.db.rpc("deletion_code_nonce");
  const row = (Array.isArray(n.data) ? n.data[0] : n.data) as { nonce?: unknown; key_id?: unknown } | null;
  const nonce = fromBytea(row?.nonce);
  // no code for this session, or one made with another key (a rotation since): the person asks for a new code
  const mac = nonce && row?.key_id === key.id ? codeMac(key.key, caller.userId, caller.sessionId, nonce, body.code as string) : Buffer.alloc(32);
  const out = await caller.db.rpc("close_my_account_with_code", { p_mac: toBytea(mac), p_via: caller.via });
  if (out.error) {
    const code = dbCode(out.error);
    if (REFUSED.has(code)) return NextResponse.json({ reason: code }, { status: 409 });
    await report("accountCloseFailed", "account", { code: out.error.code });
    return NextResponse.json({ reason: "failed" }, { status: 500 });
  }
  const res = (out.data ?? {}) as { result?: string; left?: number; handovers?: unknown };
  if (res.result === "already_closed") return NextResponse.json({ closed: true, already: true });
  if (res.result !== "closed") {
    return NextResponse.json({ reason: res.result ?? "failed", ...(typeof res.left === "number" ? { left: res.left } : {}) }, { status: 422 });
  }

  // closed from here on: as /api/account/close (every session asked to end; the rest of the deletion now or by retry)
  if (caller.site) {
    const revoked = await revokeAllSessions(caller.site.auth);
    if (revoked !== "revoked") { try { await report("deletionStepFailed", "account", { code: "global_signout" }); } catch { /* the ban still applies */ } }
    if (revoked === "failed") { try { await caller.site.auth.signOut({ scope: "local" }); } catch { /* the ban and the lock-out still apply */ } }
  }
  let appleRevoked = false;
  try {
    const p = await processDeletion(caller.userId, await serviceDeps());
    if (p.result === "failed") await report("deletionStepFailed", "account", { code: p.code });
    appleRevoked = p.result === "done" && p.apple === "revoked";
  } catch {
    await report("deletionStepFailed", "account", { code: "exception" });
  }
  const handovers = Math.max(0, Number(res.handovers ?? 0) || 0);
  return NextResponse.json({ closed: true, appleLinked: caller.appleLinked, appleRevoked, handovers });
}

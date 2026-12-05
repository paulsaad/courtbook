import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { processPhoto } from "@/lib/playerPhoto/process";
import { PHOTO, toPgBytea } from "@/lib/playerPhoto/shared";
import { photoCaller, type PhotoCallerResult } from "@/lib/playerPhoto/caller";

/**
 * DRAFT — the player's own photo: POST uploads or replaces it, DELETE removes it.
 *
 * The only writer. The bytes a browser sends are never stored: they are decoded and re-encoded here (processPhoto),
 * and only the result is written, by set_player_photo, which refuses any caller but the server. The photo lives in
 * the database row, so there is no storage object to orphan and nothing to clean up if the write fails.
 *
 * Called by the website (session cookie, same-origin only) and by the app (Bearer access token): photoCaller decides
 * which, and never mixes the two. Limits, refusals and the re-encoding are the same for both.
 */

const REFUSALS: Record<string, { status: number; error: string }> = {
  account_closed: { status: 403, error: "This account is closed." },
  suspended: { status: 403, error: "Your account is suspended, so you cannot change your photo." },
  // review requirement 3: the server-side limit (claim_photo_upload: 10 attempts an hour per account)
  too_many_uploads: { status: 429, error: "You've changed your photo many times in the last hour. Please try again later." },
  // 0111 forward recovery: moderation unavailable, so new photos are paused; the current photo is unchanged
  uploads_paused: { status: 503, error: "New photos are paused for now. Your current photo hasn't changed. Please try again later." },
};

const MAX_BODY = PHOTO.maxBody;

/** Read a request body up to `cap` bytes. "too_large" as soon as it exceeds the cap (or declares more); null if unreadable. */
async function readCapped(request: Request, cap: number): Promise<Uint8Array<ArrayBuffer> | "too_large" | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > cap) return "too_large";
  if (!request.body) return null;
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > cap) { await reader.cancel().catch(() => {}); return "too_large"; }
      parts.push(value);
    }
  } catch { return null; }   // the client went away mid-upload: nothing was stored or counted
  const out = new Uint8Array(new ArrayBuffer(total));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

function refused(r: Extract<PhotoCallerResult, { ok: false }>) {
  return r.reason === "cross_site"
    ? NextResponse.json({ error: "Forbidden." }, { status: 403 })
    : NextResponse.json({ error: "Sign in first." }, { status: 401 });
}

export async function POST(request: Request) {
  const who = await photoCaller(request, { change: true });
  if (!who.ok) return refused(who);
  const user = { id: who.caller.userId };

  // The body is measured BEFORE it is parsed (review 3 Dec): a declared length over the cap is refused without reading,
  // and the stream is read only up to the cap, so an oversized or endless body (no or a false Content-Length) never
  // reaches the multipart parser or memory beyond MAX_BODY. Vercel's own ceiling is 4.5 MB; MAX_BODY sits under it.
  const body = await readCapped(request, MAX_BODY);
  if (body === "too_large") return NextResponse.json({ error: "That photo is too large. Please pick a smaller one." }, { status: 413 });
  const type = request.headers.get("content-type") ?? "";
  if (body === null || !/^multipart\/form-data;/i.test(type)) return NextResponse.json({ error: "Choose a photo to upload." }, { status: 400 });
  const form = await new Response(body, { headers: { "content-type": type } }).formData().catch(() => null);   // malformed multipart → 400
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a photo to upload." }, { status: 400 });
  if (file.size > PHOTO.maxInput) return NextResponse.json({ error: "That photo is too large. Please pick a smaller one." }, { status: 413 });

  // review requirement 3 (26 Nov): every attempt is counted on the server BEFORE the image is decoded, so a stream of
  // uploads (decodable or not) is refused after the limit without costing a decode
  const claim = await createAdminClient().rpc("claim_photo_upload", { p_actor: user.id });
  if (claim.error) {
    const known = REFUSALS[claim.error.message ?? ""];
    if (known) return NextResponse.json({ error: known.error }, { status: known.status });
    console.error(`player-photo: could not check the upload limit (${claim.error.code}: ${claim.error.message})`);
    return NextResponse.json({ error: "Your photo could not be saved because of a problem on our side. Please try again." }, { status: 500 });
  }

  const p = await processPhoto(Buffer.from(await file.arrayBuffer()));
  if (!p.ok) {
    return p.reason === "not_image"
      ? NextResponse.json({ error: "That file is not a photo we can read. Try a JPEG, PNG or WebP." }, { status: 415 })
      : NextResponse.json({ error: "That photo is too large. Please pick a smaller one." }, { status: 413 });
  }

  const { data, error } = await createAdminClient().rpc("set_player_photo", {
    p_actor: user.id, p_image: toPgBytea(p.webp), p_width: p.width, p_height: p.height,
  });
  if (error) {
    const known = REFUSALS[error.message ?? ""];
    if (known) return NextResponse.json({ error: known.error }, { status: known.status });
    console.error(`player-photo: could not save (${error.code}: ${error.message})`);
    return NextResponse.json({ error: "Your photo could not be saved because of a problem on our side. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ version: data as number, state: "pending" });   // 0111: visible to others only after approval
}

export async function DELETE(request: Request) {
  const who = await photoCaller(request, { change: true });
  if (!who.ok) return refused(who);
  const { error } = await who.caller.db.rpc("remove_player_photo");
  if (error) {
    console.error(`player-photo: could not remove (${error.code}: ${error.message})`);
    return NextResponse.json({ error: "Your photo could not be removed because of a problem on our side. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ removed: true });
}

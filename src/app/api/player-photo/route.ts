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
};

function refused(r: Extract<PhotoCallerResult, { ok: false }>) {
  return r.reason === "cross_site"
    ? NextResponse.json({ error: "Forbidden." }, { status: 403 })
    : NextResponse.json({ error: "Sign in first." }, { status: 401 });
}

export async function POST(request: Request) {
  const who = await photoCaller(request, { change: true });
  if (!who.ok) return refused(who);
  const user = { id: who.caller.userId };

  const form = await request.formData().catch(() => null);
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
  return NextResponse.json({ version: data as number });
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

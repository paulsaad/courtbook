import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { processPhoto } from "@/lib/playerPhoto/process";
import { PHOTO, toPgBytea } from "@/lib/playerPhoto/shared";
import { photoCaller, type PhotoCallerResult } from "@/lib/playerPhoto/caller";
import { screenPhoto, screeningCopy, type ScreenOutcome } from "@/lib/playerPhoto/screening";
import { report } from "@/lib/report";

/**
 * DRAFT — the player's own photo: POST uploads or replaces it, DELETE removes it.
 *
 * #222 (automatic screening, no pre-approval). POST, in this order, and nothing is stored unless every step passes:
 *   1. claim_photo_screening: account refusals, uploads paused, photo rules not accepted, the per-account limit; returns
 *      a ticket (the player's removal epoch). Before the image is decoded.
 *   2. processPhoto: decode and re-encode to the stored 256 px WebP (unchanged).
 *   3. screeningCopy: the same crop, at most 640 px, in memory only.
 *   4. take_photo_screening_unit: the global daily cap, right before the provider is called (it stops spending).
 *   5. screenPhoto: one SafeSearch call; anything but a clean pass refuses (fail closed).
 *   6. publish_player_photo(ticket): the only publication; refused if the photo was removed or hidden since step 1.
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
  // #222: the photo rules (one-time agreement) are checked on the server before anything is sent for screening
  rules_not_accepted: { status: 403, error: "Please accept the photo rules first." },
  // #222: removed or hidden while this upload was being checked: a late upload never restores it
  superseded: { status: 409, error: "Your photo was removed while this one was being checked. Please upload it again." },
};

/** The answers of the screening steps (proposal §1, §5.4). The player is never told which rule a photo broke. */
export const SCREENING_ANSWERS = {
  flagged: { status: 422, error: "We couldn't use this photo. Please choose another one.", code: "photo_rejected" },
  unavailable: { status: 503, error: "We couldn't check this photo. Please try again later. Your current photo hasn't changed.", code: "screening_unavailable" },
  busy: { status: 503, error: "Photo uploads are busy today. Please try again tomorrow. Your current photo hasn't changed.", code: "screening_capacity" },
} as const;

/**
 * Every refusal carries a stable `code` beside its words (API contract for the app, 5 Dec), so the app can tell apart
 * an intentional pause (`uploads_paused`), a temporary screening failure (`screening_unavailable`), the daily capacity
 * (`screening_capacity`), a rejected photo (`photo_rejected`), a superseded upload (`superseded`) and the rules
 * (`rules_not_accepted`), without parsing text. The database refusals keep their own names as codes.
 */
const refusal = (code: string, a: { status: number; error: string }) => NextResponse.json({ error: a.error, code }, { status: a.status });

/** The global daily cap (proposal §5.4). A constant, not a setting: raising it is a reviewed change. */
export const SCREENINGS_PER_DAY = 500;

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
  if (r.reason === "blocked") return NextResponse.json({ error: "This account is closed." }, { status: 403 });
  if (r.reason === "unknown") return NextResponse.json({ error: "account_check_failed" }, { status: 500 });   // Aux W1: not an expired sign-in; the app says "Couldn't save"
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
  // uploads (decodable or not) is refused after the limit without costing a decode. #222: the claim also checks the
  // photo rules and returns the ticket that publication must present.
  const claim = await createAdminClient().rpc("claim_photo_screening", { p_actor: user.id });
  if (claim.error) {
    const known = REFUSALS[claim.error.message ?? ""];
    if (known) return refusal(claim.error.message, known);
    console.error(`player-photo: could not check the upload limit (${claim.error.code}: ${claim.error.message})`);
    return NextResponse.json({ error: "Your photo could not be saved because of a problem on our side. Please try again." }, { status: 500 });
  }
  const ticket = claim.data as number;

  const input = Buffer.from(await file.arrayBuffer());
  const p = await processPhoto(input);
  if (!p.ok) {
    return p.reason === "not_image"
      ? NextResponse.json({ error: "That file is not a photo we can read. Try a JPEG, PNG or WebP." }, { status: 415 })
      : NextResponse.json({ error: "That photo is too large. Please pick a smaller one." }, { status: 413 });
  }
  const copy = await screeningCopy(input);
  if (!copy) return NextResponse.json({ error: "That file is not a photo we can read. Try a JPEG, PNG or WebP." }, { status: 415 });

  const unit = await createAdminClient().rpc("take_photo_screening_unit", { p_cap: SCREENINGS_PER_DAY });
  if (unit.error || unit.data !== true) {
    if (!unit.error) await report("photoScreeningCapReached", "media");
    else console.error(`player-photo: could not take a screening unit (${unit.error.code}: ${unit.error.message})`);
    const a = unit.error ? SCREENING_ANSWERS.unavailable : SCREENING_ANSWERS.busy;
    return refusal(a.code, a);
  }

  // Vercel's per-invocation OIDC token (Workload Identity Federation, when set up; unused otherwise)
  const verdict: ScreenOutcome = await screenPhoto(copy.jpeg, { subjectToken: request.headers.get("x-vercel-oidc-token") });
  if (verdict.outcome !== "pass") {
    if (verdict.outcome === "flagged") return refusal(SCREENING_ANSWERS.flagged.code, SCREENING_ANSWERS.flagged);
    await report(verdict.outcome === "unreadable" ? "photoScreeningUnreadable" : "photoScreeningUnavailable", "media",
      { code: verdict.outcome === "not_configured" ? "not_configured" : verdict.why });
    return refusal(SCREENING_ANSWERS.unavailable.code, SCREENING_ANSWERS.unavailable);
  }

  const { data, error } = await createAdminClient().rpc("publish_player_photo", {
    p_actor: user.id, p_ticket: ticket, p_image: toPgBytea(p.webp), p_width: p.width, p_height: p.height,
  });
  if (error) {
    const known = REFUSALS[error.message ?? ""];
    if (known) return refusal(error.message, known);
    console.error(`player-photo: could not save (${error.code}: ${error.message})`);
    return NextResponse.json({ error: "Your photo could not be saved because of a problem on our side. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ version: data as number, state: "approved" });   // #222: screened, published at once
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

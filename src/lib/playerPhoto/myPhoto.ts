/**
 * The signed-in player's own photo state, for the profile page.
 *
 * - 0111 (pre-approval): my_photo() → { state, approved_version, pending_version, declined_version, declined_at }.
 *   No row means the account is suspended or closing: shown as no photo.
 * - Before 0111: my_photo_version() → the (only, immediately public) version, or null.
 * - Neither available (no photo schema), or any error: null, and the profile shows no photo controls at all.
 *
 * "declined" applies to declined_version only: a newer upload, an approval or a removal clears it in the database,
 * so an old refusal is never shown against a newer picture.
 */
import { isMissingFunction } from "@/lib/missingFunction";

export type MyPhoto = { approved: number | null; pending: number | null; declined: number | null };
type Rpc = { rpc: (fn: string) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> };
type Row = { state: string; approved_version: number | null; pending_version: number | null; declined_version: number | null };

export async function loadMyPhoto(db: Rpc): Promise<MyPhoto | null> {
  try {
    const now = await db.rpc("my_photo");
    if (!now.error) {
      const r = (Array.isArray(now.data) ? now.data[0] : null) as Row | null;
      if (!r) return { approved: null, pending: null, declined: null };
      return { approved: r.approved_version ?? null, pending: r.pending_version ?? null, declined: r.state === "declined" ? r.declined_version ?? null : null };
    }
    if (!isMissingFunction(now.error)) return null;           // a real failure: no controls rather than a wrong state
    const old = await db.rpc("my_photo_version");
    if (old.error) return null;
    return { approved: (old.data as number | null) ?? null, pending: null, declined: null };
  } catch {
    return null;
  }
}

/**
 * Photo UX (18 Dec, Paul's final wording): whether the signed-in player has agreed to the photo rules (0117,
 * photo_rules_accepted). true/false from the server; null when it cannot say (no such function yet, or any error):
 * the page then shows the two first-photo lines, and the Add photo tap records the agreement as usual.
 */
export async function loadPhotoRulesAccepted(db: Rpc): Promise<boolean | null> {
  try {
    const r = await db.rpc("photo_rules_accepted");
    return r.error ? null : r.data === true;
  } catch {
    return null;
  }
}

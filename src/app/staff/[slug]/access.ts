"use server";
/* Review of #441 at 84c9c0d6: an already-open private page re-checks, without the user doing anything, that the
 * same account still holds the same rank at this club (on opening, coming back to the tab, a back/forward restore and
 * every minute). Nothing is sent but the club's slug; the answer is the account's opaque tag and rank. */
import { memberOf } from "./memberOf";

export type Access = { ok: true; viewer: string; rank: number } | { ok: false; error: "not_member" };

export async function accessNow(slug: string): Promise<Access> {
  const m = await memberOf(slug);
  return m ? { ok: true, viewer: m.viewer, rank: m.club.rank } : { ok: false, error: "not_member" };
}

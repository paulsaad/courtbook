import { createHash } from "node:crypto";

/** An opaque tag of the signed-in account for the private club pages: the page and every answer carry it, so a page
 *  opened by one account never shows an answer obtained by another account in the same browser (review of #441 at
 *  84c9c0d6: account switching on an open page). Not the account id itself. Server-side only. */
export function viewerTag(userId: string): string {
  return createHash("sha256").update(`matchslot-viewer:${userId}`).digest("hex").slice(0, 16);
}

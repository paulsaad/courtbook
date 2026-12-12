import "server-only";
/** Paul's P2 (12 Dec): what a staff page searches for, or which customer it shows, is kept in a short-lived
 *  HttpOnly cookie (set by the privateSearch action), never in the address. */
import { cookies } from "next/headers";

import { cookieName, type Area } from "./privateKeys";

/** Read what a page searches for or shows (server components only). */
export async function readPrivate(area: Area): Promise<{ q: string; c: string | null }> {
  const jar = await cookies();
  const q = (jar.get(cookieName(area, "q"))?.value ?? "").slice(0, 60);
  const c = area === "customers" ? jar.get(cookieName(area, "c"))?.value ?? null : null;
  return { q, c: c && /^(player|guest):/.test(c) ? c.slice(0, 200) : null };
}

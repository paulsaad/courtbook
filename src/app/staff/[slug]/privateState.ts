import "server-only";
/** Paul's P2 (12 Dec): what a staff page searches for, or which customer it shows, is kept in a short-lived
 *  HttpOnly cookie (set by the privateSearch action), never in the address. Read only for the same session, account,
 *  club and role that stored it (review of #441). */
import { cookies } from "next/headers";
import type { PortalContext } from "@/lib/club/portal";
import { cookieName, sessionIdOf, unseal, type Area, type Binding } from "./privateKeys";

export async function bindingOf(ctx: Pick<PortalContext, "supabase" | "userId" | "club">): Promise<Binding> {
  return { u: ctx.userId, s: await sessionIdOf(ctx.supabase as never), k: ctx.club.club_id, r: ctx.club.role };
}

/** Read what a page searches for or shows (server components only). */
export async function readPrivate(area: Area, ctx: Pick<PortalContext, "supabase" | "userId" | "club">): Promise<{ q: string; c: string | null }> {
  const jar = await cookies(); const b = await bindingOf(ctx);
  if (!b.s) return { q: "", c: null };
  const q = (unseal(jar.get(cookieName(ctx.club.slug, area, "q"))?.value, b) ?? "").slice(0, 60);
  const c = area === "customers" ? unseal(jar.get(cookieName(ctx.club.slug, area, "c"))?.value, b) : null;
  return { q, c: c && /^(player|guest):/.test(c) ? c.slice(0, 200) : null };
}

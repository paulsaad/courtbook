"use server";
/** Paul's P2 (12 Dec, a commercial privacy requirement): customer names, phone numbers and search terms never appear
 *  in the website's addresses, so they never reach the hosting provider's request logs, browser history or shared
 *  links. A search or a chosen customer is sent in the body of a POST (this server action) and kept, for 30 minutes,
 *  in an HttpOnly, SameSite=Strict cookie limited to this club's workspace path; the page then opens at a clean
 *  address (only dates, page numbers and filters that name nobody). */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { portalContext } from "@/lib/club/portal";
import { cookieName, PRIVATE_MAX_AGE, seal, sessionIdOf, type Area, type Binding } from "./privateKeys";

function slugOf(v: FormDataEntryValue | null): string {
  const s = String(v ?? "");
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(s)) throw new Error("bad slug");
  return s;
}

async function put(slug: string, area: Area, k: "q" | "c", v: string | null, b: Binding) {
  const jar = await cookies();
  // Secure on the hosted site (always https); a local test server runs on plain http
  const opts = { path: `/staff/${slug}`, httpOnly: true, sameSite: "strict" as const, secure: process.env.VERCEL === "1", maxAge: PRIVATE_MAX_AGE };
  if (v) jar.set(cookieName(slug, area, k), seal(b, v), opts); else jar.set(cookieName(slug, area, k), "", { ...opts, maxAge: 0 });
}

const ymd = (v: FormDataEntryValue | null) => { const s = String(v ?? ""); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };
const pick = (v: FormDataEntryValue | null, allowed: readonly string[]) => { const s = String(v ?? ""); return allowed.includes(s) ? s : ""; };

/** The one form action for both workspaces' searches: op = search | pick | close | every | clear. */
export async function privateSearch(form: FormData): Promise<void> {
  const slug = slugOf(form.get("slug"));
  // review of #441: only a member of this club (portalContext: not found otherwise), bound to this session and role
  const ctx = await portalContext(slug);
  const b: Binding = { u: ctx.userId, s: await sessionIdOf(ctx.supabase as never), k: ctx.club.club_id, r: ctx.club.role };
  if (!b.s) redirect(`/login?next=${encodeURIComponent(`/staff/${slug}/overview`)}`);
  const area = (form.get("area") === "bookings" ? "bookings" : "customers") as Area;
  const op = String(form.get("op") ?? "search");
  const q = String(form.get("q") ?? "").trim().slice(0, 60);
  if (area === "customers") {
    if (op === "search") { await put(slug, area, "q", q || null, b); await put(slug, area, "c", null, b); }
    if (op === "pick") { const key = String(form.get("key") ?? ""); await put(slug, area, "c", /^(player|guest):/.test(key) ? key.slice(0, 200) : null, b); }
    if (op === "close") await put(slug, area, "c", null, b);
    if (op === "clear") { await put(slug, area, "q", null, b); await put(slug, area, "c", null, b); }
    const page = Number(form.get("page")) > 1 ? `?page=${Math.min(1000, Math.floor(Number(form.get("page"))))}` : "";
    redirect(`/staff/${slug}/customers${op === "pick" || op === "close" ? page : ""}`);
  }
  // bookings: the day list's filters stay in the address (they name nobody); the name-or-phone search does not
  if (op === "search" || op === "every") await put(slug, area, "q", q || null, b);
  if (op === "clear") await put(slug, area, "q", null, b);
  const nav = new URLSearchParams();
  const date = ymd(form.get("date")); if (date) nav.set("date", date);
  const days = pick(form.get("days"), ["1", "7", "14"]); if (days && days !== "1") nav.set("days", days);
  const status = pick(form.get("status"), ["confirmed", "pending", "no_show", "cancelled"]); if (status) nav.set("status", status);
  const court = String(form.get("court") ?? ""); if (/^[0-9a-f-]{36}$/.test(court)) nav.set("court", court);
  if (op === "every") { nav.set("all", "1"); const f = ymd(form.get("from")), t = ymd(form.get("to")); if (f) nav.set("from", f); if (t) nav.set("to", t); }
  const s = nav.toString();
  redirect(`/staff/${slug}/bookings${s ? `?${s}` : ""}`);
}

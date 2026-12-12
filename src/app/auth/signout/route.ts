import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { privateCookiesOf } from "@/app/staff/[slug]/privateKeys";

/**
 * Ordinary sign-out (F2, Paul 26 Nov): ends THIS browser's session only. The person's other devices stay signed in.
 * Ending every session is for account closure (api/account/close, scope "global") and explicit security actions.
 * Local sign-out clears this browser's session cookies before it asks Supabase Auth to revoke this session's refresh
 * token, so this browser is signed out even if Supabase Auth cannot be reached from the server (auth-js 2.119). That
 * server session is then NOT revoked: it stays valid until revoked, and by Supabase's default it never expires (unless
 * the project sets a time-box or inactivity timeout; not set or verified for our projects). "Sign out of all devices"
 * (Profile) or account closure ends it. Online, the session is revoked here; an access token already issued stays
 * usable until it expires (Supabase default 1 h), for every scope.
 * This route runs on the server: a browser with no connection cannot reach it at all, and stays signed in, as before.
 * Review of #441 (12 Dec): the private search cookies of every club workspace this account can open are cleared here
 * (each lives on its own /staff/<slug> path). Whatever is left anywhere is unreadable anyway: it is bound to this
 * session, which ends now.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  let slugs: string[] = [];
  try {
    const { data } = await supabase.rpc("my_clubs");
    slugs = ((data ?? []) as { slug: string }[]).map((c) => c.slug).filter((s) => /^[a-z0-9][a-z0-9-]{0,62}$/.test(s));
  } catch { /* signed out already, or the database is unreachable: the session binding still applies */ }
  await supabase.auth.signOut({ scope: "local" });
  // through the same cookie store as the session cookies (Next writes that store's changes on the response; headers
  // appended by hand alongside them were not kept). One name per club, each on its own /staff/<slug> path.
  const jar = slugs.length ? await cookies() : null;
  for (const slug of slugs) for (const name of privateCookiesOf(slug))
    jar!.set(name, "", { path: `/staff/${slug}`, expires: new Date(0), maxAge: 0, httpOnly: true, sameSite: "strict", secure: process.env.VERCEL === "1" });
  const res = NextResponse.redirect(new URL("/", request.url), { status: 303 });
  return res;
}

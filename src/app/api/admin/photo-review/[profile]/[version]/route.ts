import { createClient } from "@/lib/supabase/server";
import { UUID, fromPgBytea } from "@/lib/playerPhoto/shared";

/**
 * DRAFT (0111, photo pre-approval) — one pending photo, for a photo moderator reviewing it. Website only (cookie).
 *
 * The database decides (photo_review_image runs as the caller): a listed photo moderator who is an active admin, never
 * their own photo, never an account that is suspended or closing, and only the exact version asked for. Anything else
 * (not signed in, not a moderator, a replaced or removed photo, a closing account, no schema) is the same 404.
 * Never cached anywhere.
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" };
const NONE = () => new Response(null, { status: 404, headers: NO_STORE });
const VERSION = /^[1-9][0-9]{0,9}$/;

export async function GET(request: Request, { params }: { params: Promise<{ profile: string; version: string }> }) {
  const { profile, version } = await params;
  if (!UUID.test(profile) || !VERSION.test(version) || Number(version) > 2147483647) return NONE();
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return NONE();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NONE();

  const { data, error } = await supabase.rpc("photo_review_image", { p_profile: profile, p_version: Number(version) });
  if (error) {
    if (/forbidden|stale_version|account_closed|version_required|Could not find the function|PGRST202/.test(`${error.code} ${error.message}`)) return NONE();
    console.error(`photo-review: read failed (${error.code})`);
    return new Response(null, { status: 500, headers: NO_STORE });
  }
  const bytes = fromPgBytea(data);
  if (!bytes) return NONE();
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      ...NO_STORE,
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
    },
  });
}

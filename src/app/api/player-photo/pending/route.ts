import { photoCaller } from "@/lib/playerPhoto/caller";
import { fromPgBytea } from "@/lib/playerPhoto/shared";

/**
 * DRAFT (0111, photo pre-approval) — the caller's OWN photo that is waiting for approval. Nobody else's: the database
 * function my_pending_photo() reads only auth.uid()'s row, and returns nothing while the account is suspended or closing.
 *
 * The website asks with its cookie, the app with its Bearer token (photoCaller). No pending photo, signed out or a
 * refused token: the same 404. Never cached (a pending picture can be declined or replaced at any moment).
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const NONE = () => new Response(null, { status: 404, headers: NO_STORE });

export async function GET(request: Request) {
  const who = await photoCaller(request, { change: false });
  if (!who.ok && who.reason === "unknown") return new Response(null, { status: 500, headers: NO_STORE });   // not "no photo"
  if (!who.ok) return NONE();
  const { data, error } = await who.caller.db.rpc("my_pending_photo");
  if (error) {
    if (/Could not find the function|PGRST202/.test(`${error.code} ${error.message}`)) return NONE();
    console.error(`player-photo/pending: read failed (${error.code})`);
    return new Response(null, { status: 500, headers: NO_STORE });
  }
  const row = (data as { image: string; version: number }[] | null)?.[0];
  const bytes = row ? fromPgBytea(row.image) : null;
  if (!row || !bytes) return NONE();
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      ...NO_STORE,
      "Content-Type": "image/webp",
      "X-Photo-Version": String(row.version),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

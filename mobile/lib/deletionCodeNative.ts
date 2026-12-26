import { supabase } from "./supabase";
import { serverVariant } from "./appIdentity";
import { DELETION_SERVER } from "./appleDeletionNative";
import type { CodeDeps } from "./deletionCode";

/**
 * The live transport of lib/deletionCode.ts: the app's own session, JSON POST to the website the app already talks to
 * (lib/apiOrigins.ts via DELETION_SERVER). No answer (network) → null, never an exception. The code travels only in
 * the request body over HTTPS; it is not logged or kept.
 */
export function liveDeletionCodeDeps(onBeforeClose?: () => Promise<void>): CodeDeps | null {
  if (!serverVariant) return null;
  const server = DELETION_SERVER[serverVariant];
  return {
    session: async () => {
      const { data } = await supabase.auth.getSession();
      const s = data.session;
      return s?.user?.id && s.access_token ? { userId: s.user.id, token: s.access_token } : null;
    },
    post: async (path, token, body) => {
      if (body !== undefined && onBeforeClose) await onBeforeClose();   // gate 5: the closing marker before the close is sent
      try {
        const r = await fetch(`${server}${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        let json: unknown = null;
        try { json = await r.json(); } catch { /* not JSON */ }
        return { status: r.status, body: json };
      } catch {
        return null;
      }
    },
  };
}

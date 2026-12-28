import { supabase } from "./supabase";
import { ChunkedSecureStore, type OwnerRemoval } from "./secureStorage";
import type { CloseAuth } from "./accountClosing";

/**
 * 28 Dec (Paul, before C2): this phone's sign-in is cleared after an account deletion ONLY while it is still the deleted
 * account's. The client library's own sign-out (auth.signOut) clears whatever session is stored when it runs, and it also
 * revokes that session on the server, so it is never used for this: another account that signed in a moment earlier
 * would be signed out. Instead the stored session is removed by its owner's id, as one step on the storage key
 * (ChunkedSecureStore.removeIfOwner), and the session screen is told to read the session again.
 */
const listeners = new Set<() => void>();
/** lib/session.tsx: read the session again after a bound local removal (the client library emits no event for it). */
export function onLocalSessionRemoved(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

const storageKey = (): string | null => {
  const k = (supabase.auth as unknown as { storageKey?: unknown }).storageKey;
  return typeof k === "string" && k ? k : null;
};

export async function forgetLocalSession(subject: string): Promise<OwnerRemoval> {
  const key = storageKey();
  if (!key) return "failed";
  const r = await ChunkedSecureStore.removeIfOwner(key, subject);
  if (r === "removed") for (const cb of [...listeners]) { try { cb(); } catch { /* one listener can't stop the others */ } }
  return r;
}

/** The auth the deletion flow uses on a device: the client's own calls, plus the bound local removal. */
export const deletionAuth: CloseAuth = {
  getSession: () => supabase.auth.getSession(),
  getUser: () => supabase.auth.getUser(),
  admin: { signOut: (jwt, scope) => supabase.auth.admin.signOut(jwt, scope) },
  signOut: (o) => supabase.auth.signOut(o),
  forgetLocal: forgetLocalSession,
};

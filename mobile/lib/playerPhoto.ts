import { useQuery, useQueryClient } from "@tanstack/react-query";
import { onlineManager } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { installedVariant } from "./appIdentity";
import { DELETION_SERVER } from "./appleDeletionNative";
import { useSession } from "./session";
import type { Variant } from "./variant";

/**
 * B3: one optional profile picture per player (0101). The database decides who sees whose photo
 * (can_see_player_photo: the player themself, and co-players in a non-cancelled game as organiser or accepted
 * player, until 30 days after it; never across a block; never for a closing or suspended account). The app only asks.
 *
 * - Reading: player_photo(p_subject) as the signed-in player. No row = "show initials": the same answer for "no photo"
 *   and "not allowed", so the app can't learn whether a stranger has a photo.
 * - Which players in a game have a visible photo, and its version: match_photo_versions(p_match). The version is part
 *   of the cache key, so a replaced, removed or hidden photo is never shown from an old entry, and a photo the viewer
 *   may no longer see (block, game over 30 days, account closed) disappears at the next read.
 * - Removing my photo: remove_player_photo(), as me.
 * - Uploading: only the website route can write (set_player_photo is server-only: it decodes, re-encodes to a
 *   256 px WebP and strips EXIF and location). The app shrinks the picked image on the phone first (≤ 1024 px JPEG)
 *   to keep uploads small; the route enforces 4 MB, 10 attempts an hour, closed and suspended accounts.
 */
export const PHOTO_SERVER: Record<Variant, string> = DELETION_SERVER;   // the website the app already talks to, per app
export const SHRINK_TO = 1024;
export const MAX_UPLOAD = 4 * 1024 * 1024;

export const PHOTO_TEXT = {
  add: "Add photo",
  change: "Change photo",
  remove: "Remove photo",
  removeTitle: "Remove your photo?",
  removeBody: "Players in your games will see your initials instead.",
  who: "Optional. Only you and the players in your games can see it.",   // the website's wording (#191)
  offline: "You're offline. Connect and try again.",
  tooLarge: "That photo is too large. Pick a smaller one.",
  // texts follow Main's contract (docs/profile-photo/API.md, #189); HEIC is never sent: the phone re-encodes to JPEG
  notImage: "That file is not a photo we can read. Try a JPEG, PNG or WebP.",
  noFile: "Choose a photo to upload.",
  unconfirmed: "We couldn't confirm whether your new photo was saved. Check your profile again in a moment.",
  prepareFailed: "That photo couldn't be prepared. Try another one.",
  tooMany: "You've changed your photo many times in the last hour. Try again later.",
  closed: "This account can't change its photo.",
  signedOut: "Sign in again, then try once more.",
  failed: "Your photo couldn't be saved. Your previous photo is unchanged. Try again.",
  removeFailed: "Your photo couldn't be removed. Try again.",
  removeUnconfirmed: "We couldn't confirm whether your photo was removed. Check your profile again in a moment.",
  saved: "Photo saved.",
  removed: "Photo removed.",
} as const;

/**
 * uncertain: the photo may have been stored (no answer): the caller re-reads the server, never retries on its own.
 * aborted: the account that started this is no longer the one signed in (or the screen that started it has gone):
 * nothing was sent, and the result is for nobody.
 */
export type UploadResult = { ok: true; version: number } | { ok: false; message: string; uncertain?: true; aborted?: true };

/** A picked image, ready to send: its local file, type and size, and the temporary files made for it (deleted after). */
export type Prepared = { uri: string; type: string; size: number | null; temp?: string[] };

/** The signed-in account and its access token, read together from one session. */
export type Authorized = { userId: string; token: string };

export type UploadDeps = {
  online: () => boolean;
  session: () => Promise<Authorized | null>;
  server: string | null;
  send: (url: string, token: string, file: Prepared) => Promise<{ status: number; body: unknown }>;
};
export type RemoveDeps = Omit<UploadDeps, "send"> & {
  remove: (url: string, token: string) => Promise<{ status: number; body: unknown }>;
};

const ABORTED = { ok: false as const, message: "", aborted: true as const };

/**
 * The authorization for a write by `forUser`: the current session's token, only if that session is `forUser`'s and the
 * operation is still wanted. Every write sends this token explicitly, so the server applies it to `forUser` and to
 * nobody else, whatever happens to the stored session afterwards (review of #194, 3 Dec: a token read from "the current
 * session" after an account switch would have written to the other account).
 */
async function authorizeFor(forUser: string, d: { session: () => Promise<Authorized | null> }, live: () => boolean) {
  if (!live()) return null;
  const s = await d.session().catch(() => null);
  if (!live() || !s || s.userId !== forUser || !s.token) return null;
  return s;
}

/** Maps the route's answers to the player's words. Nothing is retried: the route counts every attempt. */
export async function uploadPhoto(file: Prepared, d: UploadDeps, forUser: string, live: () => boolean = () => true): Promise<UploadResult> {
  if (!live()) return ABORTED;
  if (!d.online()) return { ok: false, message: PHOTO_TEXT.offline };
  if (file.size != null && file.size > MAX_UPLOAD) return { ok: false, message: PHOTO_TEXT.tooLarge };
  if (!d.server) return { ok: false, message: PHOTO_TEXT.signedOut };
  const auth = await authorizeFor(forUser, d, live);
  if (!auth) return live() ? { ok: false, message: PHOTO_TEXT.signedOut } : ABORTED;
  let r: { status: number; body: unknown };
  try { r = await d.send(`${d.server}/api/player-photo`, auth.token, file); }
  catch { return { ok: false, message: PHOTO_TEXT.unconfirmed, uncertain: true }; }   // sent, no answer: it may be stored
  const body = r.body as { version?: unknown; error?: unknown } | null;
  const said = typeof body?.error === "string" && body.error.trim() ? body.error.trim().slice(0, 200) : null;
  if (r.status === 200 && typeof body?.version === "number") return { ok: true, version: body.version };
  if (r.status === 200) return { ok: false, message: PHOTO_TEXT.unconfirmed, uncertain: true };   // stored, unreadable answer
  if (r.status === 400) return { ok: false, message: PHOTO_TEXT.noFile };
  if (r.status === 401) return { ok: false, message: PHOTO_TEXT.signedOut };
  if (r.status === 403) return { ok: false, message: said ?? PHOTO_TEXT.closed };
  if (r.status === 413) return { ok: false, message: PHOTO_TEXT.tooLarge };
  if (r.status === 415) return { ok: false, message: PHOTO_TEXT.notImage };
  if (r.status === 429) return { ok: false, message: said ?? PHOTO_TEXT.tooMany };
  return { ok: false, message: PHOTO_TEXT.failed };
}

async function currentSession(): Promise<Authorized | null> {
  const s = (await supabase.auth.getSession()).data.session;
  return s?.user?.id && s.access_token ? { userId: s.user.id, token: s.access_token } : null;
}

export const liveUploadDeps = (): UploadDeps => ({
  online: () => onlineManager.isOnline(),
  session: currentSession,
  server: installedVariant ? PHOTO_SERVER[installedVariant] : null,
  send: async (url, token, file) => {
    const form = new FormData();
    form.append("file", { uri: file.uri, name: "photo.jpg", type: file.type } as unknown as Blob);
    const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json().catch(() => null) };
  },
});

export const liveRemoveDeps = (): RemoveDeps => ({
  online: () => onlineManager.isOnline(),
  session: currentSession,
  server: installedVariant ? PHOTO_SERVER[installedVariant] : null,
  remove: async (url, token) => {
    const res = await fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json().catch(() => null) };
  },
});

/**
 * Removes `forUser`'s photo through the website route (DELETE, contract #189) with `forUser`'s own token, so it can only
 * ever remove that account's photo. No answer: "not confirmed" and the caller re-reads; never retried.
 */
export async function removePhoto(d: RemoveDeps, forUser: string, live: () => boolean = () => true): Promise<{ ok: boolean; message?: string; aborted?: true }> {
  if (!live()) return ABORTED;
  if (!d.online()) return { ok: false, message: PHOTO_TEXT.offline };
  if (!d.server) return { ok: false, message: PHOTO_TEXT.signedOut };
  const auth = await authorizeFor(forUser, d, live);
  if (!auth) return live() ? { ok: false, message: PHOTO_TEXT.signedOut } : ABORTED;
  let r: { status: number; body: unknown };
  try { r = await d.remove(`${d.server}/api/player-photo`, auth.token); }
  catch { return { ok: false, message: PHOTO_TEXT.removeUnconfirmed }; }
  if (r.status === 200) return { ok: true };
  if (r.status === 401) return { ok: false, message: PHOTO_TEXT.signedOut };
  return { ok: false, message: PHOTO_TEXT.removeFailed };
}

/** "\x89504e…" (PostgREST bytea) → base64. */
export function byteaToBase64(hex: string): string | null {
  if (!/^\\x([0-9a-f]{2})+$/i.test(hex)) return null;
  const h = hex.slice(2);
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.substr(i * 2, 2), 16);
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | (b << 8) | c;
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] + (i + 1 < bytes.length ? chars[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? chars[n & 63] : "=");
  }
  return out;
}

/**
 * Every protected key carries the viewer: an answer read for account A is filed under A, so even a late answer that
 * lands after B signed in is never shown to B (the cache is also emptied on every account change, lib/session.tsx).
 */
export const photoKeys = {
  versions: (viewer: string, match: string) => ["photo-versions", viewer, match] as const,
  mine: (user: string) => ["my-photo-version", user] as const,
  image: (viewer: string, subject: string, version: number) => ["photo", viewer, subject, version] as const,
};

function useViewer(): string | null {
  const s = useSession();
  return s.status === "signed-in" ? s.session.user.id : null;
}

/**
 * Who in this game has a photo the signed-in player may see, and its version. Fails closed: signed out, an error, or a
 * re-read that failed (the earlier answer may be out of date: a block, a removal, the 30 days ending) all mean no
 * photos, initials for everyone, until a read succeeds.
 */
export function useMatchPhotoVersions(matchId: string | null | undefined, signedIn: boolean) {
  const viewer = useViewer();
  const q = useQuery({
    queryKey: photoKeys.versions(viewer ?? "", matchId ?? ""),
    enabled: !!matchId && signedIn && !!viewer,
    refetchOnMount: "always",   // contract: re-read whenever the game screen is shown (a block or a removal shows at once)
    queryFn: async () => {
      const { data, error } = await supabase.rpc("match_photo_versions", { p_match: matchId });
      if (error) throw error;
      return new Map(((data ?? []) as { profile_id: string; version: number }[]).map((r) => [r.profile_id, r.version]));
    },
  });
  return { ...q, data: !viewer || q.isError ? undefined : q.data };
}

/** My own photo's version, only while `userId` is the account signed in. */
export function useMyPhotoVersion(userId: string | null) {
  const viewer = useViewer();
  const q = useQuery({
    queryKey: photoKeys.mine(userId ?? ""),
    enabled: !!userId && viewer === userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_photo_version");
      if (error) throw error;
      return (data as number | null) ?? null;
    },
  });
  return { ...q, data: viewer === userId ? q.data : undefined };
}

/** The image as a data URI, for one version. A version that is no longer the current one (replaced) reads as none. */
export function usePhotoImage(subject: string | null | undefined, version: number | null | undefined) {
  const viewer = useViewer();
  return useQuery({
    queryKey: photoKeys.image(viewer ?? "", subject ?? "", version ?? 0),
    enabled: !!viewer && !!subject && version != null,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("player_photo", { p_subject: subject });
      if (error) throw error;
      const row = (data as { image: string; version: number }[] | null)?.[0];
      if (!row || row.version !== version) return null;
      const b64 = byteaToBase64(row.image);
      return b64 ? `data:image/webp;base64,${b64}` : null;
    },
  });
}

/** After my photo changed: my version, and every game's versions, are read again. */
export function usePhotoChanged() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["my-photo-version"] });
    void qc.invalidateQueries({ queryKey: ["photo-versions"] });
  };
}

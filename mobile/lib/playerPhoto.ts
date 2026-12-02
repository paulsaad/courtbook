import { useQuery, useQueryClient } from "@tanstack/react-query";
import { onlineManager } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { installedVariant } from "./appIdentity";
import { DELETION_SERVER } from "./appleDeletionNative";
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
  saved: "Photo saved.",
  removed: "Photo removed.",
} as const;

/** uncertain: the photo may have been stored (no answer): the caller re-reads the server, never retries on its own */
export type UploadResult = { ok: true; version: number } | { ok: false; message: string; uncertain?: true };

/** A picked image, ready to send: its local file, type and size. */
export type Prepared = { uri: string; type: string; size: number | null };

export type UploadDeps = {
  online: () => boolean;
  token: () => Promise<string | null>;
  server: string | null;
  send: (url: string, token: string, file: Prepared) => Promise<{ status: number; body: unknown }>;
};

/** Maps the route's answers to the player's words. Nothing is retried: the route counts every attempt. */
export async function uploadPhoto(file: Prepared, d: UploadDeps): Promise<UploadResult> {
  if (!d.online()) return { ok: false, message: PHOTO_TEXT.offline };
  if (file.size != null && file.size > MAX_UPLOAD) return { ok: false, message: PHOTO_TEXT.tooLarge };
  const token = await d.token();
  if (!token || !d.server) return { ok: false, message: PHOTO_TEXT.signedOut };
  let r: { status: number; body: unknown };
  try { r = await d.send(`${d.server}/api/player-photo`, token, file); }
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

export const liveUploadDeps = (): UploadDeps => ({
  online: () => onlineManager.isOnline(),
  token: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  server: installedVariant ? PHOTO_SERVER[installedVariant] : null,
  send: async (url, token, file) => {
    const form = new FormData();
    form.append("file", { uri: file.uri, name: "photo.jpg", type: file.type } as unknown as Blob);
    const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, body: await res.json().catch(() => null) };
  },
});

export async function removePhoto(): Promise<{ ok: boolean; message?: string }> {
  if (!onlineManager.isOnline()) return { ok: false, message: PHOTO_TEXT.offline };
  const { error } = await supabase.rpc("remove_player_photo");
  return error ? { ok: false, message: PHOTO_TEXT.removeFailed } : { ok: true };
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

export const photoKeys = {
  versions: (match: string) => ["photo-versions", match] as const,
  mine: (user: string | null) => ["my-photo-version", user] as const,
  image: (subject: string, version: number) => ["photo", subject, version] as const,
};

/** Who in this game has a photo the signed-in player may see, and its version. Empty when signed out or on error. */
export function useMatchPhotoVersions(matchId: string | null | undefined, signedIn: boolean) {
  return useQuery({
    queryKey: photoKeys.versions(matchId ?? ""),
    enabled: !!matchId && signedIn,
    refetchOnMount: "always",   // contract: re-read whenever the game screen is shown (a block or a removal shows at once)
    queryFn: async () => {
      const { data, error } = await supabase.rpc("match_photo_versions", { p_match: matchId });
      if (error) throw error;
      return new Map(((data ?? []) as { profile_id: string; version: number }[]).map((r) => [r.profile_id, r.version]));
    },
  });
}

export function useMyPhotoVersion(userId: string | null) {
  return useQuery({
    queryKey: photoKeys.mine(userId),
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_photo_version");
      if (error) throw error;
      return (data as number | null) ?? null;
    },
  });
}

/** The image as a data URI, for one version. A version that is no longer the current one (replaced) reads as none. */
export function usePhotoImage(subject: string | null | undefined, version: number | null | undefined) {
  return useQuery({
    queryKey: photoKeys.image(subject ?? "", version ?? 0),
    enabled: !!subject && version != null,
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

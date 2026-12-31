import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isMissingFunction } from "./safety";
import { onlineManager } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { serverVariant } from "./appIdentity";
import { DELETION_SERVER } from "./appleDeletionNative";
import { useSession } from "./session";
import { File as FsFile, UploadType } from "expo-file-system";
import { diagnose } from "./diagnostics";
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
 *   256 px WebP and strips EXIF and location). The app shrinks the picked image on the phone first (≤ 640 px JPEG)
 *   to keep uploads small; the route enforces 4 MB, 10 attempts an hour, closed and suspended accounts.
 */
export const PHOTO_SERVER: Record<Variant, string> = DELETION_SERVER;   // the website the app already talks to, per app
// 18 Dec (photo UX, speed): 640 px. The server screens a copy of at most 640 px and stores 256 px
// (src/app/api/player-photo/route.ts), so anything larger is sent for nothing: 640² is 39 % of 1024²'s pixels.
export const SHRINK_TO = 640;
export const MAX_UPLOAD = 4 * 1024 * 1024;

export const PHOTO_TEXT = {
  // The rules, in the photo sheet (device test, 5 Dec: rules and privacy belong to the upload flow, not the Profile page)
  rules: "Use a photo that's fine for everyone to see. No nudity or sexual content, violence, hate or political content.",
  sheetTitle: "Profile photo",
  // what is happening, said at once (device test 5 Dec); "not saved yet" until the server has answered
  opening: "Opening your photos…",
  preparing: "Preparing your photo… not saved yet",
  uploading: "Sending your photo… not saved yet",
  removing: "Removing…",
  openAdd: "Profile photo. Add a photo",
  openChange: "Profile photo. Change or remove your photo",
  add: "Add photo",
  change: "Change photo",
  remove: "Remove photo",
  removeTitle: "Remove your photo?",
  removeBody: "Others will see your initials instead.",
  who: "Optional. Only you and the players in your games can see it.",   // the website's wording (#191), before pre-approval
  // pre-approval (0111, #198): the website's exact texts (PHOTO_TEXT in src/app/profile/ProfilePhoto.tsx)
  // review of #194, round 3: never publish without moderation; a server without pre-approval (0111) takes no uploads
  uploadsUnavailable: "Adding a photo isn't available yet.",
  whoChecked: "Optional. New photos are checked by our team first. Only you and the players in your games can see your photo.",
  pending: "Waiting for approval. Other players see your current photo, or your initials, until then.",
  declined: "Your new photo wasn't approved. You can choose another one.",
  offline: "You're offline. Try again when you're connected.",
  tooLarge: "That photo is too large. Try another one.",
  // texts follow Main's contract (docs/profile-photo/API.md, #189); HEIC is never sent: the phone re-encodes to JPEG
  notImage: "We can't open that photo. Try another one.",
  noFile: "Choose a photo to upload.",
  unconfirmed: "We're not sure your photo was saved. Check again in a moment.",
  prepareFailed: "We can't open that photo. Try another one.",
  tooMany: "Too many changes in the last hour. Try again later.",
  // 18 Dec (photo UX): the route's sentences (paused, screening, daily cap) are the website's and the app's, one source
  // (src/app/api/player-photo/route.ts; photo0117Compat reads them); shortening them is Main's change there.
  // the route's 503 (uploads paused by the moderators' recovery switch, or not configured): nothing was stored
  paused: "New photos are paused for now. Your current photo hasn't changed. Please try again later.",
  // #254 contract (docs/profile-photo/API-CONTRACT.md): the three 503s are told apart by their sentence; each is shown
  // as it is. A 503 with none of them (e.g. a gateway's page) says the check is unavailable, never "paused".
  screeningUnavailable: "We couldn't check this photo. Please try again later. Your current photo hasn't changed.",
  dailyCapReached: "Photo uploads are busy today. Please try again tomorrow. Your current photo hasn't changed.",
  // 403 before the one-time photo rules are accepted (accept_photo_rules)
  rulesRequired: "Please accept the photo rules first.",
  // the rules (#254 contract, identical on web and app; wording pending Paul's and counsel's review)
  rulesTitle: "Photo rules",
  rulesAllowed: "Your profile photo can be almost anything: you, your sport, your team's logo, a pet, a landscape, a car or a cartoon. Normal sportswear and swimwear are fine.",
  rulesNotAllowed: "Not allowed: nudity or sexually explicit material, graphic violence, hateful content or symbols, and political propaganda or political party symbols.",
  rulesChecks: "Photos are checked automatically, but the check can't catch everything. Other players can report a photo, and we remove photos that break these rules.",
  rulesAgree: "I agree",
  rulesNotNow: "Not now",
  rulesAccepted: "Thanks. Choose your photo again to upload it.",
  // 18 Dec (photo UX, Paul's wording): two short lines above "Add photo" on the first photo; "Photo rules" is a link to the
  // full rules. Tapping Add photo records the agreement (accept_photo_rules) before the picker opens: no dialog.
  firstLine: "Use a photo suitable for everyone to see.",
  consentLead: "By adding a photo, you agree to our ",
  fullRules: "Photo rules",
  saving: "Saving…",
  rulesFailed: "Something went wrong. Try again.",
  closed: "This account can't change its photo.",
  signedOut: "Sign in again, then try once more.",
  failed: "Couldn't save your photo. Your current photo hasn't changed.",
  // automatic screening (#222 design, decided): a refused photo is not a failure to retry; the server's neutral
  // sentence is shown, this only if it sends none
  refused: "This photo can't be used. Your current photo hasn't changed.",
  removeFailed: "Your photo couldn't be removed. Try again.",
  removeUnconfirmed: "We're not sure your photo was removed. Check again in a moment.",
  saved: "Photo saved.",
  removed: "Photo removed.",
} as const;

/**
 * uncertain: the photo may have been stored (no answer): the caller re-reads the server, never retries on its own.
 * aborted: the account that started this is no longer the one signed in (or the screen that started it has gone):
 * nothing was sent, and the result is for nobody.
 */
export type UploadResult =
  | { ok: true; version: number; state: "pending" | "approved" }
  | { ok: false; message: string; uncertain?: true; aborted?: true; rulesRequired?: true };

/** Why the route answered 503 (#254 contract): by its sentence; anything else is "unavailable" (fail closed). */
export type Unavailable = "paused" | "screening_unavailable" | "daily_cap";
export function unavailableKind(said: string | null): Unavailable {
  if (said === PHOTO_TEXT.paused || (said ?? "").startsWith("New photos are paused")) return "paused";
  if (said === PHOTO_TEXT.dailyCapReached) return "daily_cap";
  return "screening_unavailable";
}
const UNAVAILABLE_TEXT: Record<Unavailable, string> = {
  paused: PHOTO_TEXT.paused, screening_unavailable: PHOTO_TEXT.screeningUnavailable, daily_cap: PHOTO_TEXT.dailyCapReached,
};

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
  const body = r.body as { version?: unknown; state?: unknown; error?: unknown } | null;
  const said = typeof body?.error === "string" && body.error.trim() ? body.error.trim().slice(0, 200) : null;
  // 0111: { version, state: "pending" }. A server without `state` is before pre-approval: public at once (contract).
  if (r.status === 200 && typeof body?.version === "number") return { ok: true, version: body.version, state: body.state === "pending" ? "pending" : "approved" };
  if (r.status === 200) return { ok: false, message: PHOTO_TEXT.unconfirmed, uncertain: true };   // stored, unreadable answer
  if (r.status === 400) return { ok: false, message: PHOTO_TEXT.noFile };
  if (r.status === 401) return { ok: false, message: PHOTO_TEXT.signedOut };
  // the one-time photo rules first (#254): told apart from a closed or suspended account by the sentence
  if (r.status === 403 && said === PHOTO_TEXT.rulesRequired) return { ok: false, message: said, rulesRequired: true };
  if (r.status === 403) return { ok: false, message: said ?? PHOTO_TEXT.closed };
  if (r.status === 413) return { ok: false, message: PHOTO_TEXT.tooLarge };
  if (r.status === 415) return { ok: false, message: PHOTO_TEXT.notImage };
  if (r.status === 429) return { ok: false, message: said ?? PHOTO_TEXT.tooMany };
  // refused before storing: not "unconfirmed", no retry. Paused, screening unavailable and the daily cap keep their own
  // sentence (5 Dec review: every 503 used to say "paused")
  if (r.status === 503) return { ok: false, message: UNAVAILABLE_TEXT[unavailableKind(said)] };
  // #222: 422 = screening refused the photo; 409 = removed (or hidden) while it was being checked. Nothing stored.
  if (r.status === 422 || r.status === 409) return { ok: false, message: said ?? PHOTO_TEXT.refused };
  return { ok: false, message: PHOTO_TEXT.failed };
}

async function currentSession(): Promise<Authorized | null> {
  const s = (await supabase.auth.getSession()).data.session;
  return s?.user?.id && s.access_token ? { userId: s.user.id, token: s.access_token } : null;
}

export const liveUploadDeps = (): UploadDeps => ({
  online: () => onlineManager.isOnline(),
  session: currentSession,
  server: serverVariant ? PHOTO_SERVER[serverVariant] : null,
  send: sendPhotoFile,
});

/**
 * The upload itself (c6 acceptance S8, 23 Dec). Expo replaces the global fetch with expo/fetch
 * (expo/src/winter/runtime.native.ts, unless EXPO_PUBLIC_USE_RN_FETCH). Its FormData encoder accepts only text, Blob or
 * an object with bytes(), and refuses React Native's { uri, name, type } file part
 * (expo/src/winter/fetch/convertFormData.ts): the request was never sent. No server log, and the app said "not sure".
 * The local file is now sent by expo-file-system's own multipart upload (File.upload). It is native, reads the file
 * itself, and resolves for every HTTP answer, so the status mapping below is unchanged. It rejects only when no answer
 * came, which is the same "not sure" as before, now with a fixed diagnostic.
 * The route still receives multipart/form-data with the part "file", JPEG.
 */
export async function sendPhotoFile(url: string, token: string, file: Prepared, upload: PhotoUpload = nativeUpload) {
  let r: { status: number; body: string };
  try {
    r = await upload(file.uri, url, {
      httpMethod: "POST", uploadType: UploadType.MULTIPART, fieldName: "file", mimeType: file.type,
      headers: { Authorization: `Bearer ${token}` },
      // iOS: an ordinary session, not the default background one (Main's review R1): the person waits on this screen,
      // and an answer must come back to this JavaScript, or nothing is claimed
      sessionType: "foreground",
    });
  } catch (e) { diagnose("photo_upload_no_answer"); throw e; }
  let body: unknown = null;
  try { body = JSON.parse(r.body); } catch { body = null; }
  if (r.status === 200 && (body === null || typeof (body as { version?: unknown }).version !== "number")) diagnose("photo_upload_unreadable");
  return { status: r.status, body };
}
type UploadOptions = { httpMethod: "POST"; uploadType: UploadType; fieldName: string; mimeType: string; headers: Record<string, string>; sessionType: "foreground" };
export type PhotoUpload = (uri: string, url: string, o: UploadOptions) => Promise<{ status: number; body: string }>;
const nativeUpload: PhotoUpload = (uri, url, o) => new FsFile(uri).upload(url, o);

export const liveRemoveDeps = (): RemoveDeps => ({
  online: () => onlineManager.isOnline(),
  session: currentSession,
  server: serverVariant ? PHOTO_SERVER[serverVariant] : null,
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
  mine: (user: string) => ["my-photo", user] as const,
  pending: (user: string, version: number) => ["my-pending-photo", user, version] as const,
  image: (viewer: string, subject: string, version: number) => ["photo", viewer, subject, version] as const,
};

function useViewer(): string | null {
  const s = useSession();
  return s.status === "signed-in" ? s.session.user.id : null;
}

/** How often an open game or chat re-reads who may be seen (a block, a removal from the game, the 30 days ending). */
export const PHOTO_REFRESH_MS = 60_000;
/**
 * The longest a visibility answer is trusted without a successful re-read (review of #194, round 3). Offline, React
 * Query pauses the re-read instead of failing it, so without this bound a cached answer could be shown for as long as
 * the phone stays offline. Three missed refreshes; after that, initials until a read succeeds.
 */
export const PHOTO_AUTH_MAX_AGE_MS = 3 * PHOTO_REFRESH_MS;

/**
 * Who in this game has a photo the signed-in player may see, and its version. Fails closed: signed out, not enabled
 * (no longer a member, no game), an error, or a re-read that failed (the earlier answer may be out of date: a block, a
 * removal, the 30 days ending) all mean no photos, initials for everyone, until a read succeeds. A cached answer is
 * never shown while the read is not allowed (review of #194, 3 Dec). While the screen stays open it is read again at
 * least every PHOTO_REFRESH_MS, and at once when the app comes back to the foreground.
 */
export function useMatchPhotoVersions(matchId: string | null | undefined, signedIn: boolean) {
  const viewer = useViewer();
  const enabled = !!matchId && signedIn && !!viewer;
  const q = useQuery({
    queryKey: photoKeys.versions(viewer ?? "", matchId ?? ""),
    enabled,
    refetchOnMount: "always",   // contract: re-read whenever the game screen is shown (a block or a removal shows at once)
    refetchOnWindowFocus: "always",
    refetchInterval: PHOTO_REFRESH_MS,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("match_photo_versions", { p_match: matchId });
      if (error) throw error;
      return new Map(((data ?? []) as { profile_id: string; version: number }[]).map((r) => [r.profile_id, r.version]));
    },
  });
  // re-render when the answer reaches its age limit, even if nothing else changes (offline, paused)
  const [, expire] = useState(0);
  const age = Date.now() - q.dataUpdatedAt;
  const fresh = q.dataUpdatedAt > 0 && age < PHOTO_AUTH_MAX_AGE_MS;
  useEffect(() => {
    if (!enabled || !fresh) return;
    const t = setTimeout(() => expire((n) => n + 1), PHOTO_AUTH_MAX_AGE_MS - age + 1);
    return () => clearTimeout(t);
  }, [enabled, fresh, q.dataUpdatedAt, age]);
  return { ...q, data: enabled && !q.isError && fresh ? q.data : undefined };
}

/**
 * My own photo's state (contract 0111, docs/profile-photo/API.md "Pre-approval"):
 *   pending  — `pending` is waiting; `approved` (or none) is what others see meanwhile
 *   declined — `declined` was refused and nothing newer is waiting
 *   approved — others in shared games see `approved`
 *   none     — no photo
 * null: no row, the account is suspended or closing (initials). `preapproval` is false on a server before 0111, where
 * my_photo() does not exist: there, my_photo_version() is the photo others see, at once.
 */
export type MyPhoto = {
  state: "pending" | "declined" | "approved" | "none";
  approved: number | null; pending: number | null; declined: number | null;
  preapproval: boolean;
} | null;

type Answer = PromiseLike<{ data: unknown; error: unknown }>;
/** The two reads, as literal calls (the stage-compatibility gate reads them). */
export type MyPhotoReads = { myPhoto: () => Answer; myPhotoVersion: () => Answer };
const liveMyPhotoReads: MyPhotoReads = {
  myPhoto: () => supabase.rpc("my_photo"),
  myPhotoVersion: () => supabase.rpc("my_photo_version"),
};

export async function fetchMyPhoto(reads: MyPhotoReads = liveMyPhotoReads): Promise<MyPhoto> {
  const { data, error } = await reads.myPhoto();
  if (!error) {
    const r = (data as { state: string; approved_version: number | null; pending_version: number | null; declined_version: number | null }[] | null)?.[0];
    if (!r) return null;
    const state = (["pending", "declined", "approved", "none"] as const).find((x) => x === r.state);
    if (!state) throw new Error(`my_photo: unknown state ${String(r.state).slice(0, 20)}`);
    return {
      state, preapproval: true,
      approved: r.approved_version ?? null,
      pending: state === "pending" ? r.pending_version ?? null : null,
      declined: state === "declined" ? r.declined_version ?? null : null,   // never an old refusal against a new picture
    };
  }
  if (!isMissingFunction(error)) throw error;
  const old = await reads.myPhotoVersion();
  if (old.error) throw old.error;
  const v = (old.data as number | null) ?? null;
  return { state: v == null ? "none" : "approved", approved: v, pending: null, declined: null, preapproval: false };
}

/** My own photo's state, only while `userId` is the account signed in. Re-read every minute while one is waiting. */
export function useMyPhoto(userId: string | null) {
  const viewer = useViewer();
  const q = useQuery({
    queryKey: photoKeys.mine(userId ?? ""),
    enabled: !!userId && viewer === userId,
    refetchOnMount: "always",
    refetchInterval: (query) => (query.state.data?.state === "pending" ? PHOTO_REFRESH_MS : false),
    queryFn: () => fetchMyPhoto(),
  });
  return { ...q, data: viewer === userId ? q.data : undefined };
}

/** My own waiting picture, as a data URI: only mine, only while I am signed in, only that exact version. */
export function useMyPendingImage(userId: string | null, version: number | null | undefined) {
  const viewer = useViewer();
  const enabled = !!userId && viewer === userId && version != null;
  const q = useQuery({
    queryKey: photoKeys.pending(userId ?? "", version ?? 0),
    enabled,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_pending_photo");
      if (error) throw error;
      const row = (data as { image: string; version: number }[] | null)?.[0];
      if (!row || row.version !== version) return null;
      const b64 = byteaToBase64(row.image);
      return b64 ? `data:image/webp;base64,${b64}` : null;
    },
  });
  return { ...q, data: enabled ? q.data : undefined };
}

/** The image as a data URI, for one version. A version that is no longer the current one (replaced) reads as none. */
export function usePhotoImage(subject: string | null | undefined, version: number | null | undefined) {
  const viewer = useViewer();
  const enabled = !!viewer && !!subject && version != null;
  const q = useQuery({
    queryKey: photoKeys.image(viewer ?? "", subject ?? "", version ?? 0),
    enabled,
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
  return { ...q, data: enabled ? q.data : undefined };
}

/** After my photo changed: my version, and every game's versions, are read again. */
export function usePhotoChanged() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["my-photo"] });
    void qc.invalidateQueries({ queryKey: ["photo-versions"] });
  };
}

/**
 * The one-time photo rules (#254 contract: `accept_photo_rules`, the time is kept). Asked for when the route answers
 * 403 "Please accept the photo rules first."; the person then chooses the photo again (no automatic re-send: the route
 * counts every attempt). Sent with the signed-in account's own session, only if it is still the account that asked.
 */
export async function acceptPhotoRules(rpc: (fn: string) => Promise<{ error: unknown }>, live: () => boolean = () => true): Promise<"accepted" | "failed" | "aborted"> {
  if (!live()) return "aborted";
  const r = await rpc("accept_photo_rules").catch((e: unknown) => ({ error: e }));
  if (!live()) return "aborted";
  return r.error ? "failed" : "accepted";
}

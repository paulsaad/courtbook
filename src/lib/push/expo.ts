/**
 * 0124: the Expo push API, as the sender uses it (docs: https://docs.expo.dev/push-notifications/sending-notifications/).
 * Pure functions and one injectable `post`, so every answer Expo can give is tested without the network.
 *
 * Expo answers per message, in request order: {status:"ok", id} or {status:"error", message, details:{error}}. A whole
 * request can fail instead (HTTP 429/5xx, a timeout, a network error, or {errors:[...]}): then every message in it is
 * TRANSIENT and retried with backoff by the database (record_push_results). A timeout after Expo accepted the request
 * makes that one job be handed over again on retry: Expo has no idempotency key, so hand-over is at least once; the
 * collapse id / tag make the phone replace a duplicate (plan §3.11). Never "exactly once".
 *
 * Nothing here logs a token, a payload or Expo's message text: only error codes leave this file.
 */
export const EXPO_SEND_URL = "https://exp.host/--/api/v2/push/send";
export const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
import { PUSH_TEXTS_AR } from "../i18n/serverText";

export const EXPO_BATCH = 100;          // Expo: at most 100 messages per request
export const EXPO_RECEIPT_BATCH = 1000; // Expo: at most 1000 ids per receipts request

/** What claim_push_work returns for one job. */
export type Claimed = {
  job_id: number; token: string; platform: "ios" | "android"; title: string | null; body: string | null;
  data: Record<string, unknown>; ttl: number; collapse: string | null; badge: number | null;
  /** draft 0169: set by the sender only when this server offers Arabic and the person chose it; never from the claim */
  language?: "ar" | null;
};
export type JobResult = { job: number; ok: true; ticket: string } | { job: number; ok: false; error: string; transient: boolean };

/** The four lock-screen texts (D10). The database chooses one; anything else is refused here too (defence in depth). */
export const PUSH_TEXTS = new Set(["You have a new message.", "You have new messages.", "You have a game update.", "You have a booking update.",
  "You have an account update.",     // 0157 (s11): push_category 'account' (club application and photo decisions)
  "You have a lesson update."]);     // 0159 (s12): push_category 'lessons'


/** Android channel for each text (Aux, 13 Dec, #461). The app creates exactly these three channels at launch
 *  (`mobile/lib/push/PushRoot.tsx` ANDROID_CHANNELS, in 0.8.0 and 0.9.0); a channel the app has not created would land
 *  in Android's fallback "Miscellaneous" channel, outside the player's per-channel settings. The text is chosen by the
 *  database from the notice kind (0124 push_text / push_category: chat -> messages, game kinds -> games, booking kinds
 *  -> bookings, every other kind -> no alert at all), so the lookup is total: a text without a channel is refused. */
export const ANDROID_CHANNEL_BY_TEXT: Readonly<Record<string, "messages" | "games" | "bookings" | "account" | "lessons">> = Object.freeze({
  "You have a new message.": "messages",
  "You have new messages.": "messages",
  "You have a game update.": "games",
  "You have a booking update.": "bookings",
  "You have an account update.": "account",   // 0157; the app creates the account channel at launch (#514)
  "You have a lesson update.": "lessons",     // 0159; the app creates the lessons channel at launch (coaching update)
});

/** Expo message for one claimed job. Alerts: title + one D10 text, high priority, TTL 24 h, collapse id (iOS) and tag
 *  (Android). Badge syncs (data `t: "r"`): no text, TTL 0; iOS gets `badge`, Android the data only. Token challenges
 *  (data `t: "v"`, 0135): data only, nothing visible, the database's TTL. */
export function toExpoMessage(c: Claimed): Record<string, unknown> {
  const sync = c.data?.t === "r";
  // 0135 (P-801): a token-possession challenge is data-only too: no text, no sound, no badge, its own short TTL
  const challenge = c.data?.t === "v";
  if (challenge) {
    if (c.title !== null || c.body !== null || c.badge !== null) throw new Error("push_text_refused");
    // iOS delivers a data-only push to a backgrounded app only as a background (content-available) push
    return { to: c.token, data: c.data, priority: "high", ttl: c.ttl, ...(c.platform === "ios" ? { _contentAvailable: true } : {}) };
  }
  if (!sync && (c.title !== "MatchSlot" || !c.body || !PUSH_TEXTS.has(c.body))) throw new Error("push_text_refused");
  const m: Record<string, unknown> = { to: c.token, data: c.data, priority: "high", ttl: sync ? 0 : c.ttl };
  if (!sync) {
    m.title = c.title; m.body = c.body; m.sound = "default";
    if (c.collapse) { m.collapseId = c.collapse; m.tag = c.collapse; }
    if (c.platform === "ios" && typeof c.badge === "number") m.badge = c.badge;
    if (c.platform === "android") {
      const channel = ANDROID_CHANNEL_BY_TEXT[c.body as string];
      if (!channel) throw new Error("push_text_refused");
      m.channelId = channel;
    }
    // the text is checked and the channel chosen on the English text above; only then is it shown in Arabic
    if (c.language === "ar" && PUSH_TEXTS_AR[c.body as string]) m.body = PUSH_TEXTS_AR[c.body as string];
  } else if (c.platform === "ios" && typeof c.badge === "number") {
    m.badge = c.badge;
  }
  return m;
}

const PERMANENT = new Set(["DeviceNotRegistered", "MessageTooBig", "DeveloperError"]);
/** 19 Dec (WS4): our own credentials refused (Expo's FCM/APNs credentials for the app, or the push access token): a
 *  configuration problem that affects every alert, not this one. Retried within the database's bounds (5 attempts, up
 *  to 81 minutes) so a corrected configuration still delivers, and reported on every run (CREDENTIAL_ERRORS), never
 *  dropped in silence. Before, each was a permanent failure: one wrong setting lost every alert of the period. */
export const CREDENTIAL_ERRORS = new Set(["InvalidCredentials", "MismatchSenderId", "InvalidProviderToken", "http_401", "http_403"]);
const TRANSIENT = new Set(["MessageRateExceeded", "ExpoError", "ProviderError", ...CREDENTIAL_ERRORS]);

/** Maps Expo's ticket list onto our jobs. A list of the wrong length or shape: every job transient (never "ok"). */
export function classifyTickets(jobs: Claimed[], body: unknown): JobResult[] {
  const list = (body as { data?: unknown })?.data;
  if (!Array.isArray(list) || list.length !== jobs.length) return jobs.map((j) => ({ job: j.job_id, ok: false, error: "bad_response", transient: true }));
  return jobs.map((j, i) => {
    const t = list[i] as { status?: unknown; id?: unknown; details?: { error?: unknown } } | null;
    if (t && t.status === "ok" && typeof t.id === "string" && t.id.length > 0 && t.id.length <= 100) return { job: j.job_id, ok: true, ticket: t.id };
    const code = typeof t?.details?.error === "string" ? t.details.error : "unknown";
    const safe = /^[A-Za-z]{1,40}$/.test(code) ? code : "unknown";
    return { job: j.job_id, ok: false, error: safe, transient: !PERMANENT.has(safe) && (TRANSIENT.has(safe) || safe === "unknown") };
  });
}

export type Post = (url: string, body: unknown, signal: AbortSignal) => Promise<{ status: number; json: unknown }>;

/** Sends one batch (≤ 100). Never throws: a request-level failure becomes transient results for the whole batch. */
export async function sendBatch(post: Post, jobs: Claimed[], timeoutMs: number): Promise<JobResult[]> {
  if (jobs.length === 0) return [];
  if (jobs.length > EXPO_BATCH) throw new Error("batch_too_large");
  const ready: Claimed[] = []; const refused: JobResult[] = []; const messages: Record<string, unknown>[] = [];
  for (const j of jobs) {
    try { messages.push(toExpoMessage(j)); ready.push(j); }
    catch { refused.push({ job: j.job_id, ok: false, error: "text_refused", transient: false }); }
  }
  if (ready.length === 0) return refused;
  let res: { status: number; json: unknown };
  try {
    res = await post(EXPO_SEND_URL, messages, AbortSignal.timeout(timeoutMs));
  } catch {
    return [...refused, ...ready.map((j) => ({ job: j.job_id, ok: false as const, error: "network", transient: true }))];
  }
  if (res.status === 429 || res.status >= 500) return [...refused, ...ready.map((j) => ({ job: j.job_id, ok: false as const, error: `http_${res.status}`, transient: true }))];
  if (res.status !== 200) return [...refused, ...ready.map((j) => ({ job: j.job_id, ok: false as const, error: `http_${res.status}`, transient: CREDENTIAL_ERRORS.has(`http_${res.status}`) }))];
  return [...refused, ...classifyTickets(ready, res.json)];
}

export type ReceiptResult = { job: number; ok: boolean; error?: string };

/** Receipts for tickets older than 15 minutes. Unknown or missing receipts are not recorded (asked again later, until
 *  push_receipts_due's 24 h window ends). */
export async function checkReceipts(post: Post, due: { job_id: number; ticket: string }[], timeoutMs: number): Promise<ReceiptResult[]> {
  if (due.length === 0) return [];
  let res: { status: number; json: unknown };
  try { res = await post(EXPO_RECEIPTS_URL, { ids: due.slice(0, EXPO_RECEIPT_BATCH).map((d) => d.ticket) }, AbortSignal.timeout(timeoutMs)); }
  catch { return []; }
  const data = (res.json as { data?: Record<string, { status?: unknown; details?: { error?: unknown } }> })?.data;
  if (res.status !== 200 || !data || typeof data !== "object") return [];
  const out: ReceiptResult[] = [];
  for (const d of due) {
    const r = data[d.ticket];
    if (!r) continue;
    if (r.status === "ok") out.push({ job: d.job_id, ok: true });
    else {
      const code = typeof r.details?.error === "string" && /^[A-Za-z]{1,40}$/.test(r.details.error) ? r.details.error : "unknown";
      out.push({ job: d.job_id, ok: false, error: code });
    }
  }
  return out;
}

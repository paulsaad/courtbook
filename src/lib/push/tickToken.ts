import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 0158 (18 Dec, staging finding of run #401): the database's push tick no longer puts CRON_SECRET in pg_net's queue.
 * On managed Supabase that queue (net.http_request_queue) is owned by the platform and readable through PUBLIC grants
 * the project cannot revoke, so anything queued must be worthless to a reader. The tick sends instead
 *
 *   Authorization: Bearer v1.<unix seconds>.<hex HMAC-SHA256(key = CRON_SECRET, message = "matchslot-push-send.<unix seconds>")>
 *
 * which proves the caller holds the secret, reveals nothing of it, and only says "run the push sender now", which the
 * schedule does every minute anyway. A token is accepted within TICK_TOKEN_WINDOW_S of the website's clock (either way:
 * the database's and Vercel's clocks are both synchronised). The database side is push_send_tick() in 0158, built on
 * Postgres's own sha256() (no extension); src/lib/push/tickToken.test.ts checks both sides against one vector.
 */
export const TICK_TOKEN_WINDOW_S = 120;
const PREFIX = "matchslot-push-send.";

export function tickTokenMac(secret: string, epoch: number): string {
  return createHmac("sha256", secret).update(PREFIX + String(epoch)).digest("hex");
}

/** "ok" only for a well-formed, fresh token signed with `secret`; never throws. */
export function tickTokenMatches(header: string | null, secret: string | undefined, nowS: number): "ok" | "no" {
  if (!secret || !header) return "no";
  const m = /^Bearer v1\.(\d{9,12})\.([0-9a-f]{64})$/.exec(header);
  if (!m) return "no";
  const epoch = Number(m[1]);
  if (!Number.isSafeInteger(epoch) || Math.abs(nowS - epoch) > TICK_TOKEN_WINDOW_S) return "no";
  const want = Buffer.from(tickTokenMac(secret, epoch), "hex");
  const got = Buffer.from(m[2], "hex");
  return got.length === want.length && timingSafeEqual(got, want) ? "ok" : "no";
}

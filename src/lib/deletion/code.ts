import "server-only";
import { createHmac, randomBytes, randomInt } from "node:crypto";

/**
 * The dedicated account-deletion code (draft 0172; Paul approved the design in principle, 23 Dec). Server side only.
 *
 * - The code: 6 digits from the operating system's CSPRNG (crypto.randomInt), never stored or logged.
 * - Stored by the database: only MAC = HMAC-SHA256(key, "account_deletion|<user>|<session>|" + nonce + "|<code>"),
 *   bound to the account, the session of the token that asked, and the one purpose. The nonce (16 random bytes) is
 *   per code and not secret.
 * - The key: DELETION_CODE_KEY (base64, at least 32 bytes after decoding), a server secret of the website with its own
 *   value per environment; DELETION_CODE_KEY_ID (1..1000, default 1) names it so a key can be rotated. Missing or
 *   short: deletion by code is unavailable (fail closed), never weakened.
 */
export const PURPOSE = "account_deletion";

export type CodeKey = { id: number; key: Buffer };

export function codeKeyFromEnv(env: Record<string, string | undefined> = process.env): CodeKey | null {
  const raw = env.DELETION_CODE_KEY;
  if (!raw) return null;
  let key: Buffer;
  try { key = Buffer.from(raw, "base64"); } catch { return null; }
  if (key.length < 32) return null;
  const id = env.DELETION_CODE_KEY_ID ? Number(env.DELETION_CODE_KEY_ID) : 1;
  if (!Number.isInteger(id) || id < 1 || id > 1000) return null;
  return { id, key };
}

export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const newNonce = (): Buffer => randomBytes(16);
export const isCode = (v: unknown): v is string => typeof v === "string" && /^[0-9]{6}$/.test(v);

export function codeMac(key: Buffer, user: string, session: string, nonce: Buffer, code: string): Buffer {
  return createHmac("sha256", key)
    .update(Buffer.concat([Buffer.from(`${PURPOSE}|${user}|${session}|`, "utf8"), nonce, Buffer.from(`|${code}`, "utf8")]))
    .digest();
}

/** PostgREST bytea in and out: "\x" + hex. */
export const toBytea = (b: Buffer): string => `\\x${b.toString("hex")}`;
export function fromBytea(v: unknown): Buffer | null {
  if (typeof v !== "string" || !/^\\x([0-9a-f]{2})*$/i.test(v)) return null;
  return Buffer.from(v.slice(2), "hex");
}

/** The session id inside an access token that Supabase Auth has ALREADY verified (never used to authenticate). */
export function sessionOfToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const sid = (JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { session_id?: unknown }).session_id;
    return typeof sid === "string" && /^[0-9a-f-]{36}$/i.test(sid) ? sid : null;
  } catch { return null; }
}

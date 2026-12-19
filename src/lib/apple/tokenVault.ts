import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppleToken } from "./revoke";

/**
 * 0112: encryption of stored Apple refresh tokens (design approved in principle 3 Dec; docs/m5/apple-revocation.md).
 *
 * AES-256-GCM. The key is APPLE_TOKEN_KEY (32 random bytes, base64) named by APPLE_TOKEN_KEY_ID; both are hosting
 * environment variables (Vercel "sensitive"), never in the database, the repository or a log. For a rotation the old
 * pair moves to APPLE_TOKEN_KEY_PREVIOUS / APPLE_TOKEN_KEY_PREVIOUS_ID: rows sealed with it can still be opened, new
 * rows use the current key, and a re-seal job (docs) moves the old rows before the previous key is removed.
 *
 * Additional data binds each ciphertext to its row: `${profileId}:${appleSub}`. A ciphertext copied onto another
 * account or Apple identity does not open.
 *
 * Nothing here returns or logs a token in clear: `open` gives an AppleToken, whose JSON and text forms are
 * "[apple token]"; errors are fixed codes.
 */
export type Sealed = { ciphertext: Buffer; nonce: Buffer; keyId: string };
type Key = { id: string; bytes: Buffer };
/** Why a stored token could not be opened. key_unavailable: its key id is not among the configured keys (removed too
 *  early, or a deployment without the previous key) — recoverable by configuration, so retried within the 72 hours.
 *  corrupt: the key is there but the bytes do not open (tampered, truncated, copied onto another row) — never will. */
export type Opened = { ok: true; token: AppleToken } | { ok: false; reason: "key_unavailable" | "corrupt" };
export type Vault = { seal: (token: AppleToken, profileId: string, appleSub: string) => Sealed; open: (row: Sealed, profileId: string, appleSub: string) => Opened; keyId: string };

const KEY_ID = /^[a-z0-9_-]{1,32}$/;

function readKey(b64: string | undefined, id: string | undefined): Key | null | "bad" {
  if (!b64 && !id) return null;
  if (!b64 || !id || !KEY_ID.test(id)) return "bad";
  if (!/^[A-Za-z0-9+/]{43}=$/.test(b64.trim())) return "bad";      // exactly 32 bytes in base64
  const bytes = Buffer.from(b64.trim(), "base64");
  return bytes.length === 32 ? { id, bytes } : "bad";
}

/** What is wrong with the key configuration, as a code (never the value); null when usable. */
export function vaultProblem(env: Record<string, string | undefined> = process.env): string | null {
  const cur = readKey(env.APPLE_TOKEN_KEY, env.APPLE_TOKEN_KEY_ID);
  if (cur === null) return "not_configured";
  if (cur === "bad") return "bad_key";
  const prev = readKey(env.APPLE_TOKEN_KEY_PREVIOUS, env.APPLE_TOKEN_KEY_PREVIOUS_ID);
  if (prev === "bad") return "bad_previous_key";
  if (prev && prev.id === cur.id) return "same_key_id";
  return null;
}

const aad = (profileId: string, appleSub: string) => Buffer.from(`${profileId}:${appleSub}`, "utf8");

/** The vault, or null when no usable key is configured (then nothing is stored and the feature is off). */
export function tokenVault(env: Record<string, string | undefined> = process.env): Vault | null {
  if (vaultProblem(env)) return null;
  const cur = readKey(env.APPLE_TOKEN_KEY, env.APPLE_TOKEN_KEY_ID) as Key;
  const prev = readKey(env.APPLE_TOKEN_KEY_PREVIOUS, env.APPLE_TOKEN_KEY_PREVIOUS_ID) as Key | null;
  const keys = new Map<string, Buffer>([[cur.id, cur.bytes], ...(prev ? [[prev.id, prev.bytes] as [string, Buffer]] : [])]);
  return {
    keyId: cur.id,
    seal(token, profileId, appleSub) {
      const nonce = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", cur.bytes, nonce);
      c.setAAD(aad(profileId, appleSub));
      // 19 Dec: a token issued to a named app identifier keeps it, so it is revoked with that identifier; a token without
      // one is sealed exactly as before (and opens as before, revoked with the default identifier)
      const clear = token.clientId ? JSON.stringify({ c: token.clientId, h: token.hint, t: token.reveal() }) : token.reveal();
      const body = Buffer.concat([c.update(clear, "utf8"), c.final()]);
      return { ciphertext: Buffer.concat([body, c.getAuthTag()]), nonce, keyId: cur.id };
    },
    open(row, profileId, appleSub) {
      const key = keys.get(row.keyId);
      if (!key) return { ok: false, reason: "key_unavailable" };
      if (row.nonce.length !== 12 || row.ciphertext.length < 17) return { ok: false, reason: "corrupt" };
      try {
        const d = createDecipheriv("aes-256-gcm", key, row.nonce);
        d.setAAD(aad(profileId, appleSub));
        d.setAuthTag(row.ciphertext.subarray(row.ciphertext.length - 16));
        const clear = Buffer.concat([d.update(row.ciphertext.subarray(0, row.ciphertext.length - 16)), d.final()]).toString("utf8");
        if (clear.startsWith("{")) {   // Apple's tokens never start with "{": a sealed record with its app identifier
          const r = JSON.parse(clear) as { c?: unknown; h?: unknown; t?: unknown };
          if (typeof r.t !== "string" || typeof r.c !== "string" || (r.h !== "refresh_token" && r.h !== "access_token")) return { ok: false, reason: "corrupt" };
          return { ok: true, token: new AppleToken(r.t, r.h, r.c) };
        }
        return { ok: true, token: new AppleToken(clear, "refresh_token") };
      } catch {
        return { ok: false, reason: "corrupt" };    // tampered, wrong row: unreadable (a code upstream, never the bytes)
      }
    },
  };
}

/** bytea from PostgREST arrives as "\\x…" hex; to the database it goes the same way. */
export const toPgBytea = (b: Buffer) => `\\x${b.toString("hex")}`;
export function fromPgBytea(v: unknown): Buffer | null {
  if (typeof v !== "string" || !/^\\x([0-9a-f]{2})*$/i.test(v)) return null;
  return Buffer.from(v.slice(2), "hex");
}

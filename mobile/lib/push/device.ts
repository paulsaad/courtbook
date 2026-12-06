/**
 * This phone's push binding (plan §3.1–3.2; CONTRACT-080 §3).
 *
 *  - An installation id (random UUID) and the device secret the server issued at the last bind, both in SecureStore.
 *    Never logged, never sent anywhere but the two functions below.
 *  - register_push_device(installation, token, platform, build) on sign-in, at launch and foreground (heartbeat) and on
 *    a token change, single-flight. A bind (a new installation, another account, another session) returns a NEW
 *    secret, which replaces the stored one and discards any pending forget for an older secret (O12). A heartbeat
 *    returns null and changes nothing. The answer's {badge, g} re-bases the icon.
 *  - Sign-out (O1): before the session is cleared, the forget is stored together with the secret it is for, the secret
 *    is removed, and the forget is sent at once. forget_push_device needs no session.
 *  - Offline (O2): a stored forget is sent when the connection returns while the app runs, and at every launch before
 *    anything else. One attempt run at a time: retries after 2, 8 and 30 s, then it waits for the next reconnect or
 *    launch. 'forgotten' or 'stale' ends it ('stale': nothing matched, never retried).
 */
export const FORGET_RETRY_MS = [2_000, 8_000, 30_000] as const;
const K_INSTALLATION = "push.installation";
const K_SECRET = "push.secret";
const K_FORGET = "push.forget";

export type Store = { get: (k: string) => Promise<string | null>; set: (k: string, v: string) => Promise<void>; del: (k: string) => Promise<void> };
export type RegisterAnswer = { device_secret: string | null; badge: number; g: number };
export type DeviceDeps = {
  store: Store;
  newId: () => string;
  register: (a: { p_installation: string; p_token: string; p_platform: "ios" | "android"; p_build: string }) => Promise<RegisterAnswer>;
  forget: (a: { p_installation: string; p_device_secret: string }) => Promise<"forgotten" | "stale">;
  wait: (ms: number) => Promise<void>;
};

export function parseRegisterAnswer(data: unknown): RegisterAnswer {
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  const secret = r?.device_secret;
  const badge = Number(r?.badge), g = Number(r?.g);
  if (!r || !(secret === null || (typeof secret === "string" && /^[0-9a-f]{64}$/.test(secret))) || !Number.isInteger(badge) || badge < 0 || !Number.isInteger(g) || g < 0) {
    throw new Error("register_push_device: unexpected answer");
  }
  return { device_secret: secret as string | null, badge, g };
}

export class PushDevice {
  private registering: Promise<RegisterAnswer | null> | null = null;
  private forgetting: Promise<void> | null = null;
  constructor(private readonly d: DeviceDeps) {}

  async installation(): Promise<string> {
    const have = await this.d.store.get(K_INSTALLATION);
    if (have) return have;
    const id = this.d.newId();
    await this.d.store.set(K_INSTALLATION, id);
    return id;
  }

  /** Bind or heartbeat. Single-flight: a call while one runs gets the same answer. Null when it failed (retried at the next trigger, never in a loop). */
  register(token: string, platform: "ios" | "android", build: string): Promise<RegisterAnswer | null> {
    if (this.registering) return this.registering;
    this.registering = (async () => {
      try {
        const installation = await this.installation();
        const a = await this.d.register({ p_installation: installation, p_token: token, p_platform: platform, p_build: build.slice(0, 40) });
        if (a.device_secret) {
          await this.d.store.set(K_SECRET, a.device_secret);
          await this.d.store.del(K_FORGET);          // O12: a new binding exists; an older pending forget is obsolete
        }
        return a;
      } catch {
        return null;
      } finally {
        this.registering = null;
      }
    })();
    return this.registering;
  }

  /** O1: before signing out. Stores the forget with the secret it is for, removes the secret, then tries to send it. */
  async beforeSignOut(): Promise<void> {
    const secret = await this.d.store.get(K_SECRET);
    if (!secret) return;
    const installation = await this.installation();
    await this.d.store.set(K_FORGET, JSON.stringify({ installation, secret }));
    await this.d.store.del(K_SECRET);
    await this.sendPendingForget();
  }

  /** O2: a stored forget, sent single-flight with bounded retries. Called on reconnect and at launch. */
  sendPendingForget(): Promise<void> {
    if (this.forgetting) return this.forgetting;
    this.forgetting = (async () => {
      try {
        for (let attempt = 0; attempt <= FORGET_RETRY_MS.length; attempt++) {
          const raw = await this.d.store.get(K_FORGET);
          if (!raw) return;
          let pending: { installation: string; secret: string };
          try { pending = JSON.parse(raw); } catch { await this.d.store.del(K_FORGET); return; }
          try {
            await this.d.forget({ p_installation: pending.installation, p_device_secret: pending.secret });
            // forgotten, or stale (nothing matched: a newer binding, or already gone): done either way, never retried
            const now = await this.d.store.get(K_FORGET);
            if (now === raw) await this.d.store.del(K_FORGET);
            return;
          } catch {
            if (attempt < FORGET_RETRY_MS.length) await this.d.wait(FORGET_RETRY_MS[attempt]);
          }
        }
        // three retries failed: it waits for the next reconnect or launch (never a loop)
      } finally {
        this.forgetting = null;
      }
    })();
    return this.forgetting;
  }

  async hasPendingForget(): Promise<boolean> { return (await this.d.store.get(K_FORGET)) !== null; }
}

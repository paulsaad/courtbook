/**
 * This phone's push binding (plan §3.1–3.2; CONTRACT-080 §3).
 *
 *  - An installation id (random UUID) and the device secret the server issued at the last bind, both in SecureStore.
 *    Never logged, never sent anywhere but the two functions below.
 *  - register_push_device(installation, token, platform, build) on sign-in, at launch and foreground (heartbeat) and on
 *    a token change. A bind (a new installation, another account, another session) returns a NEW secret, which
 *    replaces the stored one and discards any pending forget for an older secret (O12). A heartbeat returns null.
 *  - Sign-out (O1): the forget is stored at once (no waiting for anything in flight), with the newest secret known, and
 *    sent. forget_push_device needs no session. Offline (O2): it is sent again on reconnect and at launch.
 *
 * Overnight review of 6 Dec (ChatGPT §4), corrected here:
 *  - Every operation belongs to the account AND the session generation that started it (`Owner`). Operations run one at
 *    a time, in order (a queue), never sharing another operation's result: account B's registration is its own request,
 *    even while A's is in flight (before: B received A's promise and never registered).
 *  - An operation whose owner is no longer current never touches the current state. A registration that completes
 *    for an owner who signed out or switched has still bound the installation on the server: its new secret becomes the
 *    pending forget (the newest secret is the only one that can remove that binding), so it cannot leave an obsolete
 *    binding behind, and it is never stored as the current secret.
 *  - The forget is acknowledged only for the exact answers 'forgotten' or 'stale'. Anything else (an empty or
 *    unexpected answer, an error) keeps it pending.
 *  - Retries never hold the queue: one attempt per run; the next run is scheduled (2, 8, 30 s), then it waits for the
 *    next reconnect or launch. Sign-out never waits for a retry.
 *  - Storage failures: a secret that cannot be stored is kept in memory for this run and the condition is recorded;
 *    it is never invented or guessed later.
 */
export const FORGET_RETRY_MS = [2_000, 8_000, 30_000] as const;
const K_INSTALLATION = "push.installation";
const K_SECRET = "push.secret";
const K_FORGET = "push.forget";

export type Store = { get: (k: string) => Promise<string | null>; set: (k: string, v: string) => Promise<void>; del: (k: string) => Promise<void> };
/**
 * `proof` (0135, P-801): present only when the token is held by another account's live installation and waits for this
 * phone to prove it receives pushes for it ('pending': a challenge is on its way; 'limited': the challenges are spent
 * for now). Absent otherwise, and on databases before 0135.
 */
export type RegisterAnswer = { device_secret: string | null; badge: number; g: number; proof?: "pending" | "limited" };
/** 0135 confirm_push_token: 'proven' moves the token; the others change nothing. */
export type ConfirmAnswer = "proven" | "not_pending" | "expired" | "mismatch";
export type ForgetAnswer = "forgotten" | "stale";
export type Owner = { userId: string; generation: number };
/**
 * CONTRACT-080 rev 2 §3 (Main, 7 Dec): `p_rotate` asks for a new secret (the phone holds none, or its last register got
 * no answer); `p_current_secret` is the proof of binding the phone holds (its secret, or the one in its pending forget)
 * so a binding left by a previous account on this installation can be taken over. Without proof the server refuses
 * with `installation_bound`.
 */
export type RegisterArgs = { p_installation: string; p_token: string; p_platform: "ios" | "android"; p_build: string; p_rotate: boolean; p_current_secret: string | null };
/** The server refused because another account's binding holds this installation and no proof was given. */
export const isInstallationBound = (e: unknown): boolean => {
  const m = (e as { message?: unknown } | null)?.message;
  return typeof m === "string" && /installation_bound/.test(m);
};
export type DeviceDeps = {
  store: Store;
  newId: () => string;
  register: (a: RegisterArgs) => Promise<RegisterAnswer>;
  forget: (a: { p_installation: string; p_device_secret: string }) => Promise<ForgetAnswer>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: unknown) => void;
  /** whether this owner is still the signed-in account in the same session generation */
  isCurrent: (o: Owner) => boolean;
  /** P-801 (0135): answer a token-possession challenge. Absent, or the function missing on the server: nothing reported. */
  confirm?: (a: { p_installation: string; p_device_secret: string; p_nonce: string }) => Promise<ConfirmAnswer>;
};

const SECRET = /^[0-9a-f]{64}$/;
const wholeNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v
  : typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : null;

/** CONTRACT-080 §3: {device_secret: 64 hex or null, badge: whole number, g: whole number}. Anything else is refused. */
export function parseRegisterAnswer(data: unknown): RegisterAnswer {
  const r = (Array.isArray(data) ? (data.length === 1 ? data[0] : undefined) : data) as Record<string, unknown> | null | undefined;
  if (!r || typeof r !== "object") throw new Error("register_push_device: unexpected answer");
  const secret = r.device_secret;
  const badge = wholeNumber(r.badge), g = wholeNumber(r.g);
  if (!(secret === null || (typeof secret === "string" && SECRET.test(secret))) || badge === null || g === null) {
    throw new Error("register_push_device: unexpected answer");
  }
  if (!(r.proof === undefined || r.proof === null || r.proof === "pending" || r.proof === "limited")) throw new Error("register_push_device: unexpected answer");
  return { device_secret: secret as string | null, badge, g, ...(r.proof ? { proof: r.proof as "pending" | "limited" } : {}) };
}

/** confirm_push_token (0135): one of its four words (a one-element list, or {confirm_push_token}, accepted). Else refused. */
export function parseConfirmAnswer(data: unknown): ConfirmAnswer {
  const v = Array.isArray(data) && data.length === 1 ? data[0] : data;
  const text = typeof v === "string" ? v : v && typeof v === "object" ? (v as Record<string, unknown>).confirm_push_token : undefined;
  if (text === "proven" || text === "not_pending" || text === "expired" || text === "mismatch") return text;
  throw new Error("confirm_push_token: unexpected answer");
}

/** CONTRACT-080 §3: the text 'forgotten' or 'stale' (a one-element list of it is accepted). Anything else is refused. */
export function parseForgetAnswer(data: unknown): ForgetAnswer {
  const v = Array.isArray(data) && data.length === 1 ? data[0] : data;
  const text = typeof v === "string" ? v : v && typeof v === "object" ? (v as Record<string, unknown>).forget_push_device : undefined;
  if (text === "forgotten" || text === "stale") return text;
  throw new Error("forget_push_device: unexpected answer");
}

export type RegisterResult =
  | { kind: "bound" | "heartbeat"; badge: number; g: number; proof?: "pending" | "limited" }
  | { kind: "obsolete" }                  // the owner signed out or switched: nothing applied to the current state
  | { kind: "failed" };                   // no answer, or an unexpected one: tried again at the next trigger

export class PushDevice {
  private queue: Promise<unknown> = Promise.resolve();
  private pendingRegister = new Map<string, Promise<RegisterResult>>();   // same owner + token: one request
  private memSecret: string | null = null;            // a secret that could not be stored (this run only)
  private retryTimer: unknown = null;
  private forgetFailures = 0;
  /** diagnostics for the Connection log (no values): the last storage failure, a heartbeat without a stored secret */
  readonly conditions = { storageFailed: false, heartbeatWithoutSecret: false, answerLost: false };

  constructor(private readonly d: DeviceDeps) {}

  /** Runs `op` after every earlier operation has settled (never in parallel with one). */
  private serial<T>(op: () => Promise<T>): Promise<T> {
    const run = this.queue.then(op, op);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async read(k: string): Promise<string | null> {
    try { return await this.d.store.get(k); } catch { this.conditions.storageFailed = true; return null; }
  }
  private async write(k: string, v: string): Promise<boolean> {
    try { await this.d.store.set(k, v); return true; } catch { this.conditions.storageFailed = true; return false; }
  }
  private async remove(k: string): Promise<void> {
    try { await this.d.store.del(k); } catch { this.conditions.storageFailed = true; }
  }

  async installation(): Promise<string> {
    const have = await this.read(K_INSTALLATION);
    if (have) return have;
    const id = this.d.newId();
    await this.write(K_INSTALLATION, id);
    return id;
  }

  private async currentSecret(): Promise<string | null> {
    return (await this.read(K_SECRET)) ?? this.memSecret;
  }

  /**
   * Bind or heartbeat for `owner`. A second call for the same owner and token while one is waiting gets that same
   * request; any other owner or token gets its own, in order.
   */
  register(token: string, platform: "ios" | "android", build: string, owner: Owner): Promise<RegisterResult> {
    const key = `${owner.userId}|${owner.generation}|${token}`;
    const waiting = this.pendingRegister.get(key);
    if (waiting) return waiting;
    const run = this.serial(async (): Promise<RegisterResult> => {
      if (!this.d.isCurrent(owner)) return { kind: "obsolete" };            // never sent for a past owner
      const installation = await this.installation();
      const held = await this.currentSecret();
      const proof = held ?? (await this.pendingForgetSecret(installation));
      const rotate = !held || this.conditions.answerLost || this.conditions.heartbeatWithoutSecret;
      let a: RegisterAnswer;
      try {
        a = await this.d.register({ p_installation: installation, p_token: token, p_platform: platform, p_build: build.slice(0, 40), p_rotate: rotate, p_current_secret: proof });
      } catch (e) {
        if (isInstallationBound(e)) {
          // another account's binding still holds this phone and we have no proof: deliver our pending forget first;
          // the next trigger registers again (never a loop: one attempt per trigger)
          void this.sendPendingForget();
          return { kind: "failed" };
        }
        this.conditions.answerLost = true;   // the bind may have happened on the server: the next register rotates
        return { kind: "failed" };
      }
      if (!this.d.isCurrent(owner)) {
        // the server bound this installation to a past owner: that binding must be removed, with the newest secret
        if (a.device_secret) {
          await this.setPendingForget(installation, a.device_secret);
          void this.sendPendingForget();      // queued after this operation; a newer bind in between makes it a no-op
        }
        return { kind: "obsolete" };
      }
      if (a.device_secret) {
        this.conditions.answerLost = false; this.conditions.heartbeatWithoutSecret = false;   // a fresh secret: recovered
        this.memSecret = a.device_secret;
        if (await this.write(K_SECRET, a.device_secret)) this.memSecret = null;
        await this.remove(K_FORGET);                                         // O12: an older pending forget is obsolete
        this.forgetFailures = 0;
        if (this.retryTimer !== null) { this.d.clearTimer(this.retryTimer); this.retryTimer = null; }
        return { kind: "bound", badge: a.badge, g: a.g, ...(a.proof ? { proof: a.proof } : {}) };
      }
      if (!(await this.currentSecret())) this.conditions.heartbeatWithoutSecret = true;
      return { kind: "heartbeat", badge: a.badge, g: a.g, ...(a.proof ? { proof: a.proof } : {}) };
    }).finally(() => { this.pendingRegister.delete(key); });
    this.pendingRegister.set(key, run);
    return run;
  }

  /** The secret in this installation's pending forget (proof of the binding the phone left behind), if any. */
  private async pendingForgetSecret(installation: string): Promise<string | null> {
    const raw = await this.read(K_FORGET);
    if (!raw) return null;
    try { const p = JSON.parse(raw) as { installation?: unknown; secret?: unknown }; return p.installation === installation && typeof p.secret === "string" && SECRET.test(p.secret) ? p.secret : null; }
    catch { return null; }
  }

  private async setPendingForget(installation: string, secret: string): Promise<void> {
    await this.write(K_FORGET, JSON.stringify({ installation, secret }));
  }

  /**
   * O1: called at sign-out (any path). Stores the forget at once with the newest secret known and removes the secret;
   * resolves as soon as that is stored. Sending starts in the background (it needs no session), so a sign-out is never
   * delayed by the network: offline, it is sent on reconnect or at the next launch.
   */
  async beforeSignOut(): Promise<void> {
    const secret = await this.currentSecret();
    if (secret) {
      await this.setPendingForget(await this.installation(), secret);
      await this.remove(K_SECRET);
      this.memSecret = null;
    }
    this.forgetFailures = 0;
    void this.sendPendingForget();
  }

  /** The phone's permission was turned off while signed in: the same as a sign-out for push (the in-app counts stay). */
  unbind(): Promise<void> { return this.beforeSignOut(); }

  /**
   * O2: one attempt to send the stored forget, in the queue. 'forgotten' or 'stale' ends it; anything else keeps it,
   * and the next attempt is scheduled (2, 8, 30 s), after which it waits for a reconnect or launch (never a loop).
   */
  sendPendingForget(): Promise<void> {
    return this.serial(async () => {
      const raw = await this.read(K_FORGET);
      if (!raw) return;
      let pending: { installation?: unknown; secret?: unknown };
      try { pending = JSON.parse(raw); } catch { await this.remove(K_FORGET); return; }
      if (typeof pending.installation !== "string" || typeof pending.secret !== "string" || !SECRET.test(pending.secret)) {
        await this.remove(K_FORGET); return;
      }
      let answer: ForgetAnswer | null = null;
      try { answer = await this.d.forget({ p_installation: pending.installation, p_device_secret: pending.secret }); } catch { answer = null; }
      if (answer === "forgotten" || answer === "stale") {
        // only the record that was sent is removed: a newer one written meanwhile (a later bind's secret) stays
        if ((await this.read(K_FORGET)) === raw) await this.remove(K_FORGET);
        this.forgetFailures = 0;
        return;
      }
      if (this.forgetFailures < FORGET_RETRY_MS.length && this.retryTimer === null) {
        const wait = FORGET_RETRY_MS[this.forgetFailures++];
        this.retryTimer = this.d.setTimer(() => { this.retryTimer = null; void this.sendPendingForget(); }, wait);
      }
    });
  }

  /** A reconnect or a launch: a fresh retry budget, then one attempt. */
  retryPendingForget(): Promise<void> {
    this.forgetFailures = 0;
    return this.sendPendingForget();
  }

  async hasPendingForget(): Promise<boolean> { return (await this.read(K_FORGET)) !== null; }
  /** A binding secret is stored (or held for this run): this phone is registered with MatchSlot. */
  async hasSecret(): Promise<boolean> { return (await this.currentSecret()) !== null; }

  /**
   * P-801 (0135): this phone received a challenge naming installation `forInstallation`. Answered only when that is THIS
   * phone's installation and `owner` is still the signed-in account, in the queue, with the CURRENT secret only (never a
   * pending forget's: that binding is being left). Nothing for a past owner, another installation, a malformed nonce or
   * without a stored secret. The nonce is never stored or logged; failures are not retried (the next registration
   * issues a new challenge).
   */
  confirmToken(forInstallation: string, nonce: string, owner: Owner): Promise<ConfirmAnswer | "not-sent"> {
    return this.serial(async () => {
      if (!this.d.confirm || !this.d.isCurrent(owner) || !/^[0-9a-f]{64}$/.test(nonce)) return "not-sent";
      const installation = await this.read(K_INSTALLATION);
      const secret = await this.currentSecret();
      if (!installation || !secret || installation.toLowerCase() !== forInstallation.toLowerCase()) return "not-sent";
      try {
        const a = await this.d.confirm({ p_installation: installation, p_device_secret: secret, p_nonce: nonce });
        return this.d.isCurrent(owner) ? a : "not-sent";
      } catch { return "not-sent"; }
    });
  }
}

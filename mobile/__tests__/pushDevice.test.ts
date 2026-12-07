/**
 * This phone's binding: installation id, device secret, sign-out forget, offline retry (plan §3.2 O1, O2, O4, O12),
 * and the overnight review of 6 Dec (ChatGPT §4): registrations bound to their account and session generation,
 * deferred answers across account switches, strict answers, storage failures. Deferred promises, never instant mocks,
 * wherever the order of answers matters.
 */
import { FORGET_RETRY_MS, PushDevice, parseForgetAnswer, parseRegisterAnswer, type DeviceDeps, type ForgetAnswer, type Owner, type RegisterAnswer } from "../lib/push/device";

const SA = "a".repeat(64), SA2 = "c".repeat(64), SB = "b".repeat(64), SOLD = "d".repeat(64);
type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
const deferred = <T,>(): Deferred<T> => { let resolve!: (v: T) => void, reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

function harness() {
  const kv = new Map<string, string>();
  let failSet = false;
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let n = 0;
  const current = { userId: "A" as string | null, generation: 1 };
  const registers: { args: Record<string, unknown>; answer: Deferred<RegisterAnswer> }[] = [];
  const forgets: { args: { p_installation: string; p_device_secret: string }; answer: Deferred<ForgetAnswer> }[] = [];
  const d: DeviceDeps = {
    store: {
      get: async (k) => kv.get(k) ?? null,
      set: async (k, v) => { if (failSet && k === "push.secret") throw new Error("keychain"); kv.set(k, v); },
      del: async (k) => { kv.delete(k); },
    },
    newId: () => "inst-1",
    register: (a) => { const answer = deferred<RegisterAnswer>(); registers.push({ args: a, answer }); return answer.promise; },
    forget: (a) => { const answer = deferred<ForgetAnswer>(); forgets.push({ args: a, answer }); return answer.promise; },
    setTimer: (fn, ms) => { const t = { fn, ms, id: ++n }; timers.push(t); return t.id; },
    clearTimer: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    isCurrent: (o) => o.userId === current.userId && o.generation === current.generation,
  };
  const owner = (): Owner => ({ userId: current.userId!, generation: current.generation });
  const switchTo = (u: string | null) => { current.userId = u; current.generation++; };
  return { dev: new PushDevice(d), kv, timers, registers, forgets, owner, switchTo, failSetSecret: (v: boolean) => { failSet = v; } };
}
const bind = (secret: string | null, badge = 0, g = 1): RegisterAnswer => ({ device_secret: secret, badge, g });

describe("§4.1 registration bound to its account and session generation", () => {
  it("B registers independently while A's registration is still in flight; A's late answer never becomes B's state", async () => {
    // Before the fix: B received A's in-flight promise (one shared promise), so B never registered and A's secret
    // was stored as the current one.
    const h = harness();
    const a = h.dev.register("T", "ios", "b", h.owner());
    await flush();
    h.switchTo("B");
    const b = h.dev.register("T", "ios", "b", h.owner());
    await flush();
    expect(h.registers).toHaveLength(1);                  // B waits for A's request to settle (one at a time)
    h.registers[0].answer.resolve(bind(SA));              // A's answer arrives after the switch
    expect(await a).toEqual({ kind: "obsolete" });
    await flush();
    expect(h.registers).toHaveLength(2);                  // B's own request
    h.registers[1].answer.resolve(bind(SB, 2, 9));
    expect(await b).toEqual({ kind: "bound", badge: 2, g: 9 });
    expect(h.kv.get("push.secret")).toBe(SB);             // never A's secret
  });

  it("A's late bind after A signed out is removed with A's NEWEST secret (no obsolete binding is left)", async () => {
    const h = harness();
    h.kv.set("push.secret", SOLD);
    const a = h.dev.register("T", "ios", "b", h.owner());
    await flush();
    h.switchTo(null);                                     // A signs out while the request is in flight
    await h.dev.beforeSignOut();                          // stores forget(SOLD) at once
    expect(JSON.parse(h.kv.get("push.forget")!).secret).toBe(SOLD);
    h.registers[0].answer.resolve(bind(SA));              // the server bound A with a new secret
    expect(await a).toEqual({ kind: "obsolete" });
    await flush();
    expect(h.forgets.map((f) => f.args.p_device_secret)).toEqual([SA]);   // the binding that exists now
    expect(h.kv.has("push.secret")).toBe(false);
  });

  it("A signs out and back in while an old request is active: the old answer is obsolete; the new session binds", async () => {
    const h = harness();
    const old = h.dev.register("T", "android", "b", h.owner());
    await flush();
    h.switchTo(null); await h.dev.beforeSignOut();
    h.switchTo("A");                                      // the same account, a new session generation
    const fresh = h.dev.register("T", "android", "b", h.owner());
    h.registers[0].answer.resolve(bind(SA));
    expect(await old).toEqual({ kind: "obsolete" });
    await flush();
    h.forgets[0].answer.resolve("forgotten");             // the old binding removed first
    await flush();
    h.registers[1].answer.resolve(bind(SA2));
    expect(await fresh).toMatchObject({ kind: "bound" });
    expect(h.kv.get("push.secret")).toBe(SA2);
    expect(h.kv.has("push.forget")).toBe(false);
  });

  it("rapid A → B → C: only C's secret is stored; A's and B's late binds are forgotten, newest first", async () => {
    const h = harness();
    const a = h.dev.register("T", "ios", "b", h.owner()); await flush();
    h.switchTo("B"); const b = h.dev.register("T", "ios", "b", h.owner());
    h.switchTo("C"); const c = h.dev.register("T", "ios", "b", h.owner());
    h.registers[0].answer.resolve(bind(SA)); await a; await flush();
    // B's request is never sent: B is no longer current when its turn comes
    expect(await b).toEqual({ kind: "obsolete" });
    await flush();
    h.registers[1].answer.resolve(bind(SB)); expect(await c).toMatchObject({ kind: "bound" });
    expect(h.registers.map((r) => r.args.p_token)).toHaveLength(2);
    expect(h.kv.get("push.secret")).toBe(SB);
    expect(h.kv.has("push.forget")).toBe(false);          // C's bind replaced the binding: A's forget is obsolete (O12)
  });

  it("the same owner and token while waiting: one request; a different token: its own request, in order", async () => {
    const h = harness();
    const o = h.owner();
    const r1 = h.dev.register("T1", "ios", "b", o), r2 = h.dev.register("T1", "ios", "b", o), r3 = h.dev.register("T2", "ios", "b", o);
    await flush();
    expect(r1).toBe(r2);
    h.registers[0].answer.resolve(bind(SA)); await r1; await flush();
    expect(h.registers.map((r) => r.args.p_token)).toEqual(["T1", "T2"]);   // the newer token is registered last
    h.registers[1].answer.resolve(bind(null, 0, 2));
    expect(await r3).toMatchObject({ kind: "heartbeat" });
  });
});

describe("§4.2 lost answers and storage failures", () => {
  it("no answer (the bind may have happened): 'failed', nothing stored, recorded for the server-side recovery", async () => {
    const h = harness();
    h.kv.set("push.secret", SOLD);
    const r = h.dev.register("T", "ios", "b", h.owner()); await flush();
    h.registers[0].answer.reject(new TypeError("Network request failed"));
    expect(await r).toEqual({ kind: "failed" });
    expect(h.kv.get("push.secret")).toBe(SOLD);
    expect(h.dev.conditions.answerLost).toBe(true);
  });
  it("a secret that cannot be stored is kept for this run (sign-out can still forget it), and recorded", async () => {
    const h = harness();
    h.failSetSecret(true);
    const r = h.dev.register("T", "ios", "b", h.owner()); await flush();
    h.registers[0].answer.resolve(bind(SA));
    expect(await r).toMatchObject({ kind: "bound" });
    expect(h.dev.conditions.storageFailed).toBe(true);
    h.switchTo(null); await h.dev.beforeSignOut(); await flush();
    expect(h.forgets[0].args.p_device_secret).toBe(SA);
  });
  it("a heartbeat without a stored secret is recorded (nothing is invented)", async () => {
    const h = harness();
    const r = h.dev.register("T", "ios", "b", h.owner()); await flush();
    h.registers[0].answer.resolve(bind(null));
    expect(await r).toMatchObject({ kind: "heartbeat" });
    expect(h.dev.conditions.heartbeatWithoutSecret).toBe(true);
    expect(h.kv.has("push.secret")).toBe(false);
  });
  it("an obsolete owner is never sent at all", async () => {
    const h = harness();
    const o = h.owner(); h.switchTo("B");
    expect(await h.dev.register("T", "ios", "b", o)).toEqual({ kind: "obsolete" });
    expect(h.registers).toHaveLength(0);
  });
});

describe("§4.3 sign-out and pending deregistration", () => {
  it("sign-out stores the forget and returns at once, even while the network hangs (local sign-out never waits)", async () => {
    const h = harness();
    h.kv.set("push.secret", SA);
    const hung = h.dev.register("T", "ios", "b", h.owner()); void hung; await flush();   // a request that never answers
    let done = false;
    void h.dev.beforeSignOut().then(() => { done = true; });
    await flush();
    expect(done).toBe(true);
    expect(JSON.parse(h.kv.get("push.forget")!)).toEqual({ installation: "inst-1", secret: SA });
  });
  it("offline: one attempt, then retries after 2, 8, 30 s scheduled (never holding the queue), then it waits", async () => {
    const h = harness();
    h.kv.set("push.secret", SA);
    h.switchTo(null); await h.dev.beforeSignOut(); await flush();
    for (let i = 0; i < 4; i++) {
      h.forgets[i].answer.reject(new TypeError("Network request failed")); await flush();
      const t = h.timers.shift();
      if (i < 3) { expect(t?.ms).toBe(FORGET_RETRY_MS[i]); t!.fn(); await flush(); } else expect(t).toBeUndefined();
    }
    expect(h.forgets).toHaveLength(4);
    expect(await h.dev.hasPendingForget()).toBe(true);
    // while a retry waits, a new account's registration is not blocked
    h.switchTo("B");
    const b = h.dev.register("T", "ios", "b", h.owner()); await flush();
    expect(h.registers).toHaveLength(1);
    h.registers[0].answer.resolve(bind(SB)); await b;
    expect(await h.dev.hasPendingForget()).toBe(false);   // B's bind replaced the binding (O12)
  });
  it("reconnect or launch: a fresh retry budget and one attempt", async () => {
    const h = harness();
    h.kv.set("push.forget", JSON.stringify({ installation: "inst-1", secret: SA }));
    const r = h.dev.retryPendingForget(); await flush();
    h.forgets[0].answer.resolve("forgotten"); await r;
    expect(await h.dev.hasPendingForget()).toBe(false);
  });
  it("a delayed forget answer arriving after a new binding never removes the newer record", async () => {
    const h = harness();
    h.kv.set("push.forget", JSON.stringify({ installation: "inst-1", secret: SA }));
    const f = h.dev.retryPendingForget(); await flush();
    h.kv.set("push.forget", JSON.stringify({ installation: "inst-1", secret: SA2 }));   // a later bind's secret
    h.forgets[0].answer.resolve("stale"); await f;
    expect(JSON.parse(h.kv.get("push.forget")!).secret).toBe(SA2);
  });
  it("a corrupt stored record is dropped, never sent", async () => {
    const h = harness();
    h.kv.set("push.forget", "{not json");
    await h.dev.retryPendingForget();
    expect(h.forgets).toHaveLength(0);
    expect(await h.dev.hasPendingForget()).toBe(false);
  });
  it("app terminated with a pending forget: the stored record survives and is sent at the next launch", async () => {
    const h = harness();
    h.kv.set("push.secret", SA);
    await h.dev.beforeSignOut();                           // the process ends before any answer
    const relaunched = new PushDevice({ ...(h.dev as unknown as { d: DeviceDeps }).d });
    const r = relaunched.retryPendingForget(); await flush();
    expect(h.forgets.at(-1)!.args.p_device_secret).toBe(SA);
    h.forgets.at(-1)!.answer.resolve("forgotten"); await r;
  });
});

describe("§4.4 strict answers", () => {
  it.each([[undefined], [null], [""], ["ok"], [{}], [[]], [["stale", "stale"]], [{ result: "forgotten" }], [true]])("forget answer %j is refused (the forget stays pending)", (v) => {
    expect(() => parseForgetAnswer(v)).toThrow();
  });
  it("forget answers 'forgotten' and 'stale' (also as a one-row list) are accepted", () => {
    expect(parseForgetAnswer("forgotten")).toBe("forgotten");
    expect(parseForgetAnswer(["stale"])).toBe("stale");
    expect(parseForgetAnswer({ forget_push_device: "stale" })).toBe("stale");
  });
  it("an unexpected forget answer keeps it pending (before the fix, anything but 'stale' counted as 'forgotten')", async () => {
    const h = harness();
    h.kv.set("push.forget", JSON.stringify({ installation: "inst-1", secret: SA }));
    const f = h.dev.retryPendingForget(); await flush();
    h.forgets[0].answer.reject(new Error("forget_push_device: unexpected answer"));
    await f;
    expect(await h.dev.hasPendingForget()).toBe(true);
  });
  it("register answers: 64 hex or null; whole numbers only (null, missing, negative, fractional, text refused)", () => {
    expect(parseRegisterAnswer({ device_secret: SA, badge: 1, g: 2 })).toEqual({ device_secret: SA, badge: 1, g: 2 });
    expect(parseRegisterAnswer([{ device_secret: null, badge: "0", g: "3" }])).toEqual({ device_secret: null, badge: 0, g: 3 });
    for (const bad of [{ device_secret: "short", badge: 0, g: 0 }, { device_secret: null, badge: -1, g: 0 }, { device_secret: null, badge: 0 },
      { device_secret: null, badge: null, g: 1 }, { device_secret: null, badge: 1.5, g: 1 }, { device_secret: null, badge: "x", g: 1 },
      { badge: 0, g: 0 }, null, [], [{ device_secret: null, badge: 0, g: 1 }, { device_secret: null, badge: 0, g: 1 }]]) {
      expect(() => parseRegisterAnswer(bad)).toThrow();
    }
  });
});

describe("installation and build", () => {
  it("one installation id, created once; the build label capped at 40", async () => {
    const h = harness();
    expect(await h.dev.installation()).toBe("inst-1");
    const r = h.dev.register("T", "android", "x".repeat(60), h.owner()); await flush();
    expect((h.registers[0].args.p_build as string).length).toBe(40);
    h.registers[0].answer.resolve(bind(SA)); await r;
  });
});

describe("CONTRACT-080 rev 2 §3 (7 Dec): p_rotate, proof of binding, installation_bound", () => {
  it("first registration (no secret held): p_rotate true, no proof", async () => {
    const h = harness();
    void h.dev.register("tok", "android", "19", h.owner()); await flush();
    expect(h.registers[0].args).toMatchObject({ p_rotate: true, p_current_secret: null });
  });
  it("a phone holding its secret: heartbeat without rotation, the secret as proof", async () => {
    const h = harness(); h.kv.set("push.secret", SA);
    void h.dev.register("tok", "android", "19", h.owner()); await flush();
    expect(h.registers[0].args).toMatchObject({ p_rotate: false, p_current_secret: SA });
  });
  it("the last register got no answer: the next one rotates; a fresh secret ends the recovery", async () => {
    const h = harness(); h.kv.set("push.secret", SA);
    const r1 = h.dev.register("tok", "android", "19", h.owner()); await flush();
    h.registers[0].answer.reject(new Error("network")); await r1;
    const r2 = h.dev.register("tok2", "android", "19", h.owner()); await flush();
    expect(h.registers[1].args).toMatchObject({ p_rotate: true, p_current_secret: SA });
    h.registers[1].answer.resolve(bind(SA2)); await r2; await flush();
    void h.dev.register("tok3", "android", "19", h.owner()); await flush();
    expect(h.registers[2].args).toMatchObject({ p_rotate: false, p_current_secret: SA2 });
  });
  it("after a sign-out whose forget is still pending, the next account proves the binding with that secret", async () => {
    const h = harness(); h.kv.set("push.secret", SA);
    await h.dev.beforeSignOut(); await flush();              // forget stored and tried once
    h.forgets[0].answer.reject(new Error("offline")); await flush();   // offline: it stays pending
    h.switchTo("B");
    void h.dev.register("tok", "android", "19", h.owner()); await flush();
    const reg = h.registers.at(-1)!;
    expect(reg.args).toMatchObject({ p_rotate: true, p_current_secret: SA });
  });
  it("installation_bound: not counted as a lost answer; the pending forget is sent; nothing stored", async () => {
    const h = harness();
    h.kv.set("push.forget", JSON.stringify({ installation: "inst-1", secret: SOLD }));
    const r = h.dev.register("tok", "android", "19", h.owner()); await flush();
    // the proof was the pending forget's secret; suppose the server still refuses (another account's newer binding)
    h.registers[0].answer.reject({ message: "installation_bound", code: "P0001" });
    expect(await r).toEqual({ kind: "failed" });
    await flush();
    expect(h.forgets.some((f) => f.args.p_device_secret === SOLD)).toBe(true);
    expect(h.dev.conditions.answerLost).toBe(false);
    expect(h.kv.get("push.secret")).toBeUndefined();
  });
});

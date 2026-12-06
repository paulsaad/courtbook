/** This phone's binding: installation id, device secret, sign-out forget, offline retry (plan §3.2 O1, O2, O4, O12). */
import { FORGET_RETRY_MS, PushDevice, parseRegisterAnswer, type DeviceDeps } from "../lib/push/device";

const SECRET_A = "a".repeat(64), SECRET_B = "b".repeat(64);
function harness() {
  const kv = new Map<string, string>();
  const waits: number[] = [];
  const forgets: { p_installation: string; p_device_secret: string }[] = [];
  const forgetAnswers: (("forgotten" | "stale") | Error)[] = [];
  const registers: Record<string, unknown>[] = [];
  const registerAnswers: ({ device_secret: string | null; badge: number; g: number } | Error)[] = [];
  const d: DeviceDeps = {
    store: { get: async (k) => kv.get(k) ?? null, set: async (k, v) => { kv.set(k, v); }, del: async (k) => { kv.delete(k); } },
    newId: () => "inst-1",
    register: async (a) => { registers.push(a); const r = registerAnswers.shift() ?? { device_secret: null, badge: 0, g: 1 }; if (r instanceof Error) throw r; return r; },
    forget: async (a) => { forgets.push(a); const r = forgetAnswers.shift() ?? "forgotten"; if (r instanceof Error) throw r; return r; },
    wait: async (ms) => { waits.push(ms); },
  };
  return { dev: new PushDevice(d), kv, waits, forgets, forgetAnswers, registers, registerAnswers };
}

it("one installation id, created once", async () => {
  const h = harness();
  expect(await h.dev.installation()).toBe("inst-1");
  expect(await h.dev.installation()).toBe("inst-1");
});

it("a bind stores the new secret; a heartbeat (null) keeps it", async () => {
  const h = harness();
  h.registerAnswers.push({ device_secret: SECRET_A, badge: 2, g: 5 }, { device_secret: null, badge: 3, g: 6 });
  expect(await h.dev.register("ExponentPushToken[x]", "ios", "0.8.0(19)")).toEqual({ device_secret: SECRET_A, badge: 2, g: 5 });
  await h.dev.register("ExponentPushToken[x]", "ios", "0.8.0(19)");
  expect(h.kv.get("push.secret")).toBe(SECRET_A);
  expect(h.registers[0]).toEqual({ p_installation: "inst-1", p_token: "ExponentPushToken[x]", p_platform: "ios", p_build: "0.8.0(19)" });
});

it("single-flight: two registers at once send one request", async () => {
  const h = harness();
  await Promise.all([h.dev.register("t", "android", "b"), h.dev.register("t", "android", "b")]);
  expect(h.registers).toHaveLength(1);
});

it("O1: sign-out stores the forget with ITS secret, removes the secret, and sends it (no session needed)", async () => {
  const h = harness();
  h.registerAnswers.push({ device_secret: SECRET_A, badge: 0, g: 1 });
  await h.dev.register("t", "ios", "b");
  await h.dev.beforeSignOut();
  expect(h.forgets).toEqual([{ p_installation: "inst-1", p_device_secret: SECRET_A }]);
  expect(h.kv.has("push.secret")).toBe(false);
  expect(await h.dev.hasPendingForget()).toBe(false);
});

it("O2: offline, the forget is kept; retried 2, 8, 30 s, then it waits for the next reconnect or launch (no loop)", async () => {
  const h = harness();
  h.kv.set("push.secret", SECRET_A);
  for (let i = 0; i < 4; i++) h.forgetAnswers.push(new Error("Network request failed"));
  await h.dev.beforeSignOut();
  expect(h.waits).toEqual([...FORGET_RETRY_MS]);
  expect(h.forgets).toHaveLength(4);
  expect(await h.dev.hasPendingForget()).toBe(true);
  await h.dev.sendPendingForget();                     // reconnect: a new run, which succeeds
  expect(await h.dev.hasPendingForget()).toBe(false);
});

it("'stale' (nothing matched) ends it and is never retried", async () => {
  const h = harness();
  h.kv.set("push.secret", SECRET_A);
  h.forgetAnswers.push("stale");
  await h.dev.beforeSignOut();
  expect(h.forgets).toHaveLength(1);
  expect(await h.dev.hasPendingForget()).toBe(false);
});

it("O12: a pending forget for an older secret is discarded once a new binding exists (it can never remove the new one)", async () => {
  const h = harness();
  h.kv.set("push.secret", SECRET_A);
  h.forgetAnswers.push(new Error("offline"), new Error("offline"), new Error("offline"), new Error("offline"));
  await h.dev.beforeSignOut();                         // signed out offline: forget(A) pending
  h.registerAnswers.push({ device_secret: SECRET_B, badge: 0, g: 1 });
  await h.dev.register("t", "ios", "b");               // signed in again (B, or A again): new secret
  expect(await h.dev.hasPendingForget()).toBe(false);
  await h.dev.sendPendingForget();
  expect(h.forgets.every((f) => f.p_device_secret === SECRET_A)).toBe(true);
  expect(h.forgets).toHaveLength(4);                   // nothing sent after the new binding
  expect(h.kv.get("push.secret")).toBe(SECRET_B);
});

it("a failed register returns null and changes nothing (retried at the next trigger)", async () => {
  const h = harness();
  h.kv.set("push.secret", SECRET_A);
  h.registerAnswers.push(new Error("boom"));
  expect(await h.dev.register("t", "ios", "b")).toBeNull();
  expect(h.kv.get("push.secret")).toBe(SECRET_A);
});

it("the register answer is checked: a secret of 64 hex characters or null; whole numbers", () => {
  expect(parseRegisterAnswer({ device_secret: SECRET_A, badge: 1, g: 2 })).toEqual({ device_secret: SECRET_A, badge: 1, g: 2 });
  expect(parseRegisterAnswer([{ device_secret: null, badge: "0", g: "3" }])).toEqual({ device_secret: null, badge: 0, g: 3 });
  for (const bad of [{ device_secret: "short", badge: 0, g: 0 }, { device_secret: null, badge: -1, g: 0 }, { device_secret: null, badge: 0 }, null]) {
    expect(() => parseRegisterAnswer(bad)).toThrow();
  }
});

it("the build label is capped at 40 characters (CONTRACT-080 §3)", async () => {
  const h = harness();
  await h.dev.register("t", "android", "x".repeat(60));
  expect((h.registers[0].p_build as string).length).toBe(40);
});

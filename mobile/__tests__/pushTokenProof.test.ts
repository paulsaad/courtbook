/**
 * P-801 (Main's 0135, 9 Dec): the app's side of a token-possession challenge. A data-only {v:1,t:"v",i,n} is never
 * shown, counted, cleared or routed. It is answered once with confirm_push_token, only when `i` is THIS phone's
 * installation and the account is still signed in, with the CURRENT secret (never a pending forget's). Nothing is sent
 * for a past owner, another installation, without a secret, or on a server without the function. Push stays disabled.
 */
import { PushDevice, parseConfirmAnswer, parseRegisterAnswer, type ConfirmAnswer, type DeviceDeps, type Owner } from "../lib/push/device";
import { parseProofPush, parsePush, pushTarget } from "../lib/push/payload";
import { showInForeground } from "../lib/push/foreground";

const ME = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const INST = "33333333-3333-4333-8333-333333333333", OTHER_INST = "44444444-4444-4444-8444-444444444444";
const NONCE = "ab".repeat(32), SECRET = "c".repeat(64), OLD = "d".repeat(64);
const challenge = (over: Record<string, unknown> = {}) => ({ v: 1, t: "v", i: INST, n: NONCE, ...over });

describe("the challenge payload (0135 claim_push_work kind 'v')", () => {
  it("parses only the exact shape", () => {
    expect(parseProofPush(challenge())).toEqual({ t: "v", i: INST, n: NONCE });
    expect(parseProofPush(challenge({ v: "1" }))).toEqual({ t: "v", i: INST, n: NONCE });        // Android strings
    expect(parseProofPush(challenge({ i: INST.toUpperCase() }))?.i).toBe(INST);
    for (const bad of [challenge({ n: "short" }), challenge({ n: NONCE.toUpperCase() }), challenge({ i: "inst-1" }), challenge({ v: 2 }), challenge({ t: "r" }), null, "x", { ...challenge(), n: undefined }])
      expect(parseProofPush(bad)).toBeNull();
  });
  it("is not a Push: never shown in front, never routed, never a sync", () => {
    expect(parsePush(challenge())).toBeNull();
    expect(showInForeground(parsePush(challenge()), ME, { chat: null, game: null })).toBe(false);
    expect(pushTarget(parsePush(challenge()), ME)).toEqual({ pathname: "/" });
  });
});

describe("the answers", () => {
  it("register: proof 'pending' / 'limited' accepted, absent before 0135, anything else refused", () => {
    expect(parseRegisterAnswer({ device_secret: SECRET, badge: 0, g: 1, proof: "pending" })).toEqual({ device_secret: SECRET, badge: 0, g: 1, proof: "pending" });
    expect(parseRegisterAnswer({ device_secret: null, badge: 0, g: 1, proof: "limited" }).proof).toBe("limited");
    expect(parseRegisterAnswer({ device_secret: null, badge: 0, g: 1 })).toEqual({ device_secret: null, badge: 0, g: 1 });
    expect(() => parseRegisterAnswer({ device_secret: null, badge: 0, g: 1, proof: "proven" })).toThrow();
  });
  it("confirm: only 0135's four words", () => {
    for (const w of ["proven", "not_pending", "expired", "mismatch"] as const) expect(parseConfirmAnswer(w)).toBe(w);
    expect(parseConfirmAnswer(["proven"])).toBe("proven");
    expect(parseConfirmAnswer({ confirm_push_token: "expired" })).toBe("expired");
    for (const bad of [null, "", "ok", "confirmed", ["proven", "x"], true]) expect(() => parseConfirmAnswer(bad)).toThrow();
  });
});

function harness(opts: { confirm?: boolean; secret?: string | null; forget?: string | null } = {}) {
  const kv = new Map<string, string>([["push.installation", INST]]);
  if (opts.secret !== null) kv.set("push.secret", opts.secret ?? SECRET);
  if (opts.forget) kv.set("push.forget", JSON.stringify({ installation: INST, secret: opts.forget }));
  const current = { userId: ME as string | null, generation: 1 };
  const sent: Array<{ p_installation: string; p_device_secret: string; p_nonce: string }> = [];
  let answer: () => Promise<ConfirmAnswer> = async () => "proven";
  const d: DeviceDeps = {
    store: { get: async (k) => kv.get(k) ?? null, set: async (k, v) => { kv.set(k, v); }, del: async (k) => { kv.delete(k); } },
    newId: () => INST,
    register: async () => ({ device_secret: null, badge: 0, g: 1 }),
    forget: async () => "forgotten",
    setTimer: () => 0, clearTimer: () => {},
    isCurrent: (o) => o.userId === current.userId && o.generation === current.generation,
    ...(opts.confirm === false ? {} : { confirm: (a) => { sent.push(a); return answer(); } }),
  };
  const owner = (): Owner => ({ userId: current.userId!, generation: current.generation });
  return { dev: new PushDevice(d), sent, owner, kv, switchTo: (u: string | null) => { current.userId = u; current.generation++; }, answerWith: (f: () => Promise<ConfirmAnswer>) => { answer = f; } };
}

describe("PushDevice.confirmToken", () => {
  it("THIS installation: sends it, its CURRENT secret and the nonce, once; nothing is stored", async () => {
    const h = harness({ forget: OLD });
    expect(await h.dev.confirmToken(INST, NONCE, h.owner())).toBe("proven");
    expect(h.sent).toEqual([{ p_installation: INST, p_device_secret: SECRET, p_nonce: NONCE }]);
    expect([...h.kv.values()].some((v) => v.includes(NONCE))).toBe(false);
  });
  it("a challenge for ANOTHER installation (a hostile claim landing on the owner's phone) is ignored", async () => {
    const h = harness();
    expect(await h.dev.confirmToken(OTHER_INST, NONCE, h.owner())).toBe("not-sent");
    expect(h.sent).toHaveLength(0);
  });
  it("no current secret (signed out: only a pending forget is held): nothing sent", async () => {
    const h = harness({ secret: null, forget: OLD });
    expect(await h.dev.confirmToken(INST, NONCE, h.owner())).toBe("not-sent");
    expect(h.sent).toHaveLength(0);
  });
  it("a past owner (account switched before it ran): nothing sent", async () => {
    const h = harness();
    const o = h.owner();
    h.switchTo(OTHER);
    expect(await h.dev.confirmToken(INST, NONCE, o)).toBe("not-sent");
    expect(h.sent).toHaveLength(0);
  });
  it("the account switches while the answer is on its way: the answer is not reported to the new owner", async () => {
    const h = harness();
    let release!: (v: ConfirmAnswer) => void;
    h.answerWith(() => new Promise((r) => { release = r; }));
    const run = h.dev.confirmToken(INST, NONCE, h.owner());
    for (let i = 0; i < 30 && h.sent.length === 0; i++) await Promise.resolve();
    expect(h.sent).toHaveLength(1);
    h.switchTo(OTHER);
    release("proven");
    expect(await run).toBe("not-sent");
  });
  it("a server without confirm_push_token (or any error): nothing reported, nothing retried", async () => {
    const h = harness();
    h.answerWith(async () => { throw Object.assign(new Error("Could not find the function"), { code: "PGRST202" }); });
    expect(await h.dev.confirmToken(INST, NONCE, h.owner())).toBe("not-sent");
    expect(h.sent).toHaveLength(1);
    const none = harness({ confirm: false });
    expect(await none.dev.confirmToken(INST, NONCE, none.owner())).toBe("not-sent");
  });
  it("a malformed nonce is never sent", async () => {
    const h = harness();
    expect(await h.dev.confirmToken(INST, "x", h.owner())).toBe("not-sent");
    expect(h.sent).toHaveLength(0);
  });
});

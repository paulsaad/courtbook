/**
 * P-801 (proposal, 8 Dec): the app's side of a token-possession proof. A silent {v:1,t:"v",n,p} is never shown, counted,
 * cleared or routed; it is answered once with confirm_push_token, for the signed-in account it names, with this
 * installation's CURRENT secret (never a pending forget's), and nothing is sent for a past owner, without a secret, or
 * on a server without the function. Push stays disabled: this is the handler, prepared and tested, not activated.
 */
import { PushDevice, parseConfirmAnswer, parseRegisterAnswer, type ConfirmAnswer, type DeviceDeps, type Owner } from "../lib/push/device";
import { parseProofPush, parsePush, pushTarget } from "../lib/push/payload";
import { showInForeground } from "../lib/push/foreground";

const ME = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const NONCE = "ab".repeat(32), SECRET = "c".repeat(64), OLD = "d".repeat(64);
const proof = (over: Record<string, unknown> = {}) => ({ v: 1, t: "v", n: NONCE, p: ME, ...over });

describe("the proof payload", () => {
  it("parses only the exact shape", () => {
    expect(parseProofPush(proof())).toEqual({ t: "v", n: NONCE, p: ME });
    expect(parseProofPush(proof({ v: "1" }))).toEqual({ t: "v", n: NONCE, p: ME });       // Android strings
    for (const bad of [proof({ n: "short" }), proof({ n: NONCE.toUpperCase() }), proof({ p: "me" }), proof({ v: 2 }), proof({ t: "r" }), null, "x", { ...proof(), n: undefined }])
      expect(parseProofPush(bad)).toBeNull();
  });
  it("is not a Push: never shown in front, never routed, never a sync", () => {
    expect(parsePush(proof())).toBeNull();
    expect(showInForeground(parsePush(proof()), ME, { chat: null, game: null })).toBe(false);
    expect(pushTarget(parsePush(proof()), ME)).toEqual({ pathname: "/" });
  });
});

describe("the answers", () => {
  it("register: proof 'pending' / 'limited' accepted, absent on today's contract, anything else refused", () => {
    expect(parseRegisterAnswer({ device_secret: SECRET, badge: 0, g: 1, proof: "pending" })).toEqual({ device_secret: SECRET, badge: 0, g: 1, proof: "pending" });
    expect(parseRegisterAnswer({ device_secret: null, badge: 0, g: 1, proof: "limited" }).proof).toBe("limited");
    expect(parseRegisterAnswer({ device_secret: null, badge: 0, g: 1 })).toEqual({ device_secret: null, badge: 0, g: 1 });
    expect(() => parseRegisterAnswer({ device_secret: null, badge: 0, g: 1, proof: "confirmed" })).toThrow();
  });
  it("confirm: only 'confirmed' or 'stale'", () => {
    expect(parseConfirmAnswer("confirmed")).toBe("confirmed");
    expect(parseConfirmAnswer(["stale"])).toBe("stale");
    expect(parseConfirmAnswer({ confirm_push_token: "confirmed" })).toBe("confirmed");
    for (const bad of [null, "", "ok", ["confirmed", "x"], true]) expect(() => parseConfirmAnswer(bad)).toThrow();
  });
});

function harness(opts: { confirm?: boolean; secret?: string | null; forget?: string | null } = {}) {
  const kv = new Map<string, string>([["push.installation", "inst-1"]]);
  if (opts.secret !== null) kv.set("push.secret", opts.secret ?? SECRET);
  if (opts.forget) kv.set("push.forget", JSON.stringify({ installation: "inst-1", secret: opts.forget }));
  const current = { userId: ME as string | null, generation: 1 };
  const sent: Array<{ p_installation: string; p_device_secret: string; p_nonce: string }> = [];
  let answer: () => Promise<ConfirmAnswer> = async () => "confirmed";
  const d: DeviceDeps = {
    store: { get: async (k) => kv.get(k) ?? null, set: async (k, v) => { kv.set(k, v); }, del: async (k) => { kv.delete(k); } },
    newId: () => "inst-1",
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
  it("sends the installation, its CURRENT secret and the nonce, once; nothing is stored", async () => {
    const h = harness({ forget: OLD });
    expect(await h.dev.confirmToken(NONCE, h.owner())).toBe("confirmed");
    expect(h.sent).toEqual([{ p_installation: "inst-1", p_device_secret: SECRET, p_nonce: NONCE }]);
    expect([...h.kv.values()].some((v) => v.includes(NONCE))).toBe(false);
  });
  it("no current secret (signed out: only a pending forget is held): nothing sent", async () => {
    const h = harness({ secret: null, forget: OLD });
    expect(await h.dev.confirmToken(NONCE, h.owner())).toBe("not-sent");
    expect(h.sent).toHaveLength(0);
  });
  it("a past owner (account switched before it ran): nothing sent", async () => {
    const h = harness();
    const o = h.owner();
    h.switchTo(OTHER);
    expect(await h.dev.confirmToken(NONCE, o)).toBe("not-sent");
    expect(h.sent).toHaveLength(0);
  });
  it("the account switches while the answer is on its way: the answer is not reported to the new owner", async () => {
    const h = harness();
    let release!: (v: ConfirmAnswer) => void;
    h.answerWith(() => new Promise((r) => { release = r; }));
    const run = h.dev.confirmToken(NONCE, h.owner());
    for (let i = 0; i < 30 && h.sent.length === 0; i++) await Promise.resolve();
    expect(h.sent).toHaveLength(1);
    h.switchTo(OTHER);
    release("confirmed");
    expect(await run).toBe("not-sent");
  });
  it("a server without confirm_push_token (or any error): nothing reported, nothing retried", async () => {
    const h = harness();
    h.answerWith(async () => { throw Object.assign(new Error("Could not find the function"), { code: "PGRST202" }); });
    expect(await h.dev.confirmToken(NONCE, h.owner())).toBe("not-sent");
    expect(h.sent).toHaveLength(1);
    const none = harness({ confirm: false });
    expect(await none.dev.confirmToken(NONCE, none.owner())).toBe("not-sent");
  });
  it("a malformed nonce is never sent", async () => {
    const h = harness();
    expect(await h.dev.confirmToken("x", h.owner())).toBe("not-sent");
    expect(h.sent).toHaveLength(0);
  });
});

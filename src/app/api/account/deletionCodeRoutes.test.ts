// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { codeMac, fromBytea } from "@/lib/deletion/code";

/**
 * The deletion-code routes (draft 0172): who may call them, what reaches the database (only a MAC bound to the
 * account, the session and a fresh nonce), where the e-mail goes, and how every answer maps. Website path (cookie);
 * the app path shares the same code after deletionCaller.
 */
vi.mock("server-only", () => ({}));
const USER: { id: string; email: string; identities?: Array<{ provider: string; identity_data?: Record<string, unknown>; id?: string }> } = { id: "11111111-2222-4333-8444-555555555555", email: "own@example.test" };
const SESSION = "66666666-7777-4888-9999-000000000000";
const token = `h.${Buffer.from(JSON.stringify({ sub: USER.id, session_id: SESSION })).toString("base64url")}.s`;
let signedIn = true;
let rpc: Record<string, (a: Record<string, unknown>) => { data?: unknown; error?: { message: string; code?: string } | null }>;
const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
const sent: Array<{ to: string; subject: string; text: string }> = [];
let sendFails = false;
const reported: unknown[] = [];
const processed: string[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: signedIn ? USER : null } }),
      getSession: async () => ({ data: { session: signedIn ? { access_token: token } : null }, error: null }),
      admin: { signOut: async () => ({ error: null }) }, signOut: async () => ({}),
    },
    rpc: async (fn: string, args: Record<string, unknown> = {}) => { calls.push({ fn, args }); return { data: null, error: null, ...(rpc[fn]?.(args) ?? {}) }; },
  }),
}));
vi.mock("@/lib/deletion/codeMail", async (orig) => ({
  ...(await orig<typeof import("@/lib/deletion/codeMail")>()),
  codeMailerFromEnv: () => !process.env.GMAIL_APP_PASSWORD ? null : async (to: string, m: { subject: string; text: string }) => { if (sendFails) throw new Error("smtp down"); sent.push({ to, ...m }); },
}));
vi.mock("@/lib/deletion/pipeline", () => ({
  processDeletion: async (id: string) => { processed.push(id); return { result: "done", apple: "none" }; },
  serviceDeps: async () => ({}),
  dbCode: (e: { message?: string }) => e?.message ?? "",
}));
vi.mock("@/lib/report", () => ({ report: async (...a: unknown[]) => { reported.push(a); } }));

const send = await import("./deletion-code/route");
const close = await import("./close-with-code/route");
const KEY = Buffer.alloc(32, 9);
const req = (body: unknown = {}, headers: Record<string, string> = {}) => new Request("https://staging.matchslot.app/api/account/x", {
  method: "POST", headers: { "content-type": "application/json", origin: "https://staging.matchslot.app", "sec-fetch-site": "same-origin", host: "staging.matchslot.app", ...headers },
  body: JSON.stringify(body),
});

beforeEach(() => {
  USER.email = "own@example.test"; delete USER.identities; delete process.env.APPLE_RELAY_SENDERS;
  signedIn = true; sendFails = false; calls.length = 0; sent.length = 0; reported.length = 0; processed.length = 0;
  process.env.DELETION_CODE_KEY = KEY.toString("base64"); delete process.env.DELETION_CODE_KEY_ID;
  process.env.GMAIL_USER = "sender@example.test"; process.env.GMAIL_APP_PASSWORD = "x";
  rpc = { deletion_code_begin: () => ({ data: "ok" }) };
});

describe("the code's life is the database's", () => {
  it("expires_in_s (600) is exactly the interval 0172 deletion_code_begin stores", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/drafts/101-deletion-code/0172_account_deletion_code.sql", "utf8");
    const begin = sql.slice(sql.indexOf("function deletion_code_begin"), sql.indexOf("$$;", sql.indexOf("function deletion_code_begin")));
    expect(begin).toMatch(/now\(\) \+ interval '10 minutes'/);
    expect(readFileSync("src/app/api/account/deletion-code/route.ts", "utf8")).toMatch(/const CODE_LIFE_S = 600;/);
  });
});

describe("POST /api/account/deletion-code", () => {
  it("sends the code to the account's OWN address and stores only the MAC of that code for this session and nonce", async () => {
    const r = await send.POST(req({ email: "attacker@example.test" }));
    const body = await r.json();
    expect(r.status).toBe(200); expect(body).toEqual({ sent: true, expires_in_s: 600 });
    expect(sent.map((m) => m.to)).toEqual([USER.email]);
    const code = /Your code: (\d{6})/.exec(sent[0].text)![1];
    const a = calls.find((c) => c.fn === "deletion_code_begin")!.args;
    const nonce = fromBytea(a.p_nonce)!;
    expect(nonce.length).toBe(16); expect(a.p_key).toBe(1);
    expect(fromBytea(a.p_mac)!.equals(codeMac(KEY, USER.id, SESSION, nonce, code))).toBe(true);
    expect(JSON.stringify(calls)).not.toContain(code);
    expect(JSON.stringify(body)).not.toContain(code);
  });
  it("a failed e-mail voids that very code (502); the database limits map to 429 and 409", async () => {
    sendFails = true;
    const r = await send.POST(req());
    expect(r.status).toBe(502);
    const begun = calls.find((c) => c.fn === "deletion_code_begin")!.args, voided = calls.find((c) => c.fn === "deletion_code_void")!.args;
    expect(voided.p_nonce).toBe(begun.p_nonce);
    rpc.deletion_code_begin = () => ({ data: "too_many" }); expect((await send.POST(req())).status).toBe(429);
    rpc.deletion_code_begin = () => ({ data: "already_closing" }); expect((await send.POST(req())).status).toBe(409);
  });
  it("fails closed without the key or the sender; refuses signed-out and cross-site callers before any database call", async () => {
    delete process.env.DELETION_CODE_KEY; expect((await send.POST(req())).status).toBe(503);
    process.env.DELETION_CODE_KEY = Buffer.alloc(16).toString("base64"); expect((await send.POST(req())).status).toBe(503);
    process.env.DELETION_CODE_KEY = KEY.toString("base64"); delete process.env.GMAIL_APP_PASSWORD; expect((await send.POST(req())).status).toBe(503);
    process.env.GMAIL_APP_PASSWORD = "x"; signedIn = false; expect((await send.POST(req())).status).toBe(401);
    signedIn = true; expect((await send.POST(req({}, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect(calls.length).toBe(0); expect(sent.length).toBe(0);
  });
});

describe("POST /api/account/close-with-code", () => {
  const nonce = Buffer.alloc(16, 3);
  beforeEach(() => { rpc.deletion_code_nonce = () => ({ data: [{ nonce: `\\x${nonce.toString("hex")}`, key_id: 1 }] }); });
  it("sends the MAC of the typed code (account, session, nonce) and closes; the rest of the deletion runs", async () => {
    rpc.close_my_account_with_code = () => ({ data: { result: "closed", handovers: 0 } });
    const r = await close.POST(req({ code: "042517" }));
    expect(r.status).toBe(200); expect(await r.json()).toMatchObject({ closed: true });
    const a = calls.find((c) => c.fn === "close_my_account_with_code")!.args;
    expect(fromBytea(a.p_mac)!.equals(codeMac(KEY, USER.id, SESSION, nonce, "042517"))).toBe(true);
    expect(a.p_via).toBe("web"); expect(processed).toEqual([USER.id]);
  });
  it("maps the database's answers; nothing runs after a refusal", async () => {
    for (const [result, extra, status] of [["code_wrong", { left: 3 }, 422], ["code_expired", {}, 422], ["code_locked", {}, 422], ["no_code", {}, 422], ["code_used", {}, 422]] as const) {
      rpc.close_my_account_with_code = () => ({ data: { result, ...extra } });
      const r = await close.POST(req({ code: "111111" }));
      expect(r.status).toBe(status); expect(await r.json()).toMatchObject({ reason: result, ...extra });
    }
    rpc.close_my_account_with_code = () => ({ data: { result: "already_closed" } });
    expect(await (await close.POST(req({ code: "111111" }))).json()).toEqual({ closed: true, already: true });
    rpc.close_my_account_with_code = () => ({ error: { message: "admin_role" } });
    expect((await close.POST(req({ code: "111111" }))).status).toBe(409);
    expect(processed).toEqual([]);
  });
  it("a malformed code never reaches the database; a code from another key id gets an all-zero MAC (no oracle)", async () => {
    for (const code of ["12345", "1234567", "12a456", 123456, null]) expect((await close.POST(req({ code }))).status).toBe(422);
    expect(calls.length).toBe(0);
    rpc.deletion_code_nonce = () => ({ data: [{ nonce: `\\x${nonce.toString("hex")}`, key_id: 2 }] });
    rpc.close_my_account_with_code = () => ({ data: { result: "code_wrong", left: 4 } });
    await close.POST(req({ code: "042517" }));
    expect(fromBytea(calls.find((c) => c.fn === "close_my_account_with_code")!.args.p_mac)!.equals(Buffer.alloc(32))).toBe(true);
  });
});

describe("Apple private relay (26 Dec)", () => {
  const relay = () => { USER.email = "x7k2@privaterelay.appleid.com"; USER.identities = [{ provider: "apple", id: "001234.abc", identity_data: { sub: "001234.abc" } }]; };
  it("a relay address with no confirmed sender: 409 relay_not_ready, nothing stored, nothing sent, reported", async () => {
    relay();
    const r = await send.POST(req());
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ reason: "relay_not_ready", apple: true, fallback: "request_24h" });
    expect(calls.map((c) => c.fn)).not.toContain("deletion_code_begin");
    expect(sent).toHaveLength(0);
    expect(JSON.stringify(reported)).toContain("deletionRelayNotReady");
    expect(JSON.stringify(reported)).not.toContain("x7k2");
  });
  it("the new relay domain is treated the same", async () => {
    relay(); USER.email = "q9@private.icloud.com";
    expect((await send.POST(req())).status).toBe(409);
  });
  it("control: once the sender is a confirmed relay source, the code is sent to the relay address", async () => {
    relay(); process.env.APPLE_RELAY_SENDERS = "sender@example.test";
    const r = await send.POST(req());
    expect(r.status).toBe(200);
    expect(sent.map((m) => m.to)).toEqual(["x7k2@privaterelay.appleid.com"]);
  });
  it("a registered address other than the one sending does not unlock it", async () => {
    relay(); process.env.APPLE_RELAY_SENDERS = "someone@example.test";
    expect((await send.POST(req())).status).toBe(409);
  });
  it("an ordinary address is never affected", async () => {
    const r = await send.POST(req());
    expect(r.status).toBe(200);
    expect(sent).toHaveLength(1);
  });
  it("closing answers appleLinked, so an unconfirmed revocation shows the Stop Using text", async () => {
    relay(); process.env.APPLE_RELAY_SENDERS = "sender@example.test";
    rpc.deletion_code_nonce = () => ({ data: [{ nonce: null, key_id: "k1" }] });
    rpc.close_my_account_with_code = () => ({ data: { result: "closed", handovers: 0 } });
    const r = await close.POST(req({ code: "123456" }));
    expect(await r.json()).toMatchObject({ closed: true, appleLinked: true, appleRevoked: false });
  });
  it("an account without Apple: appleLinked false", async () => {
    rpc.deletion_code_nonce = () => ({ data: [{ nonce: null, key_id: "k1" }] });
    rpc.close_my_account_with_code = () => ({ data: { result: "closed", handovers: 0 } });
    expect(await (await close.POST(req({ code: "123456" }))).json()).toMatchObject({ closed: true, appleLinked: false });
  });
});

// @vitest-environment node
/**
 * /api/notify/email: only a holder of NOTIFY_WEBHOOK_SECRET may start the fan-out; links use SITE_URL, never the request's
 * address; a failed send stays pending for the next call. The database and SMTP are mocks.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { siteOrigin } from "@/lib/siteOrigin";
import { CHAT_EMAIL_LINE, CHAT_EMAIL_SUBJECT, emailFor } from "@/lib/notifyEmail";

const SECRET = "n".repeat(40);
let pending: Array<{ id: string; email: string; name: string | null; body: string; kind: string; match_id: string | null }>;
const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
  if (fn === "claim_notifications_to_email") return { data: pending, error: null };
  if (fn === "mark_notifications_emailed") return { data: null, error: null, args };
  throw new Error(`unexpected rpc ${fn}`);
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
// a signed-in session must not matter: the route never asks for it
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => { throw new Error("the route must not use the caller's session"); } }));

const sent: Array<{ to: string; text: string }> = [];
let failFor = new Set<string>();
const createTransport = vi.fn(() => ({
  sendMail: async (m: { to: string; text: string }) => { if (failFor.has(m.to)) throw new Error("smtp refused"); sent.push(m); },
}));
vi.mock("nodemailer", () => ({ default: { createTransport } }));

const { POST } = await import("./route");
const call = (auth?: string, url = "https://evil.example/api/notify/email") =>
  POST(new Request(url, { method: "POST", headers: auth ? { authorization: auth } : {} }));

beforeEach(() => {
  rpc.mockClear(); createTransport.mockClear(); sent.length = 0; failFor = new Set();
  process.env.NOTIFY_WEBHOOK_SECRET = SECRET;
  process.env.GMAIL_USER = "sender@example.invalid"; process.env.GMAIL_APP_PASSWORD = "app-password";
  process.env.SITE_URL = "https://courtbook.example";
  pending = [
    { id: "n1", email: "a@example.invalid", name: "A", body: "Your join request was accepted", kind: "join_accepted", match_id: "m-1" },
    { id: "n2", email: "b@example.invalid", name: "B", body: "New request to join", kind: "join_request", match_id: null },
  ];
});
const claimed = () => rpc.mock.calls.some(([fn]) => fn === "claim_notifications_to_email");

describe("who may start the fan-out", () => {
  it("no Authorization header (e.g. a signed-in browser): 401, nothing claimed or sent", async () => {
    const r = await call();
    expect(r.status).toBe(401);
    expect(claimed()).toBe(false); expect(sent).toEqual([]);
  });
  it("a wrong secret: 401", async () => {
    expect((await call(`Bearer ${"x".repeat(40)}`)).status).toBe(401);
    expect(claimed()).toBe(false);
  });
  it("a user's access token as the bearer: 401", async () => {
    expect((await call("Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.sig")).status).toBe(401);
    expect(claimed()).toBe(false);
  });
  it("secret not configured, or shorter than 32 characters: 503 for everyone, even the right header", async () => {
    delete process.env.NOTIFY_WEBHOOK_SECRET;
    expect((await call(`Bearer ${SECRET}`)).status).toBe(503);
    process.env.NOTIFY_WEBHOOK_SECRET = "short";
    expect((await call("Bearer short")).status).toBe(503);
    expect(claimed()).toBe(false);
  });
});

describe("configuration gates (checked before anything is claimed)", () => {
  it("SMTP not configured: nothing claimed, answers sent 0", async () => {
    delete process.env.GMAIL_APP_PASSWORD;
    const r = await call(`Bearer ${SECRET}`);
    expect(await r.json()).toMatchObject({ sent: 0, reason: "email not configured" });
    expect(claimed()).toBe(false);
  });
  it.each([undefined, "", "http://courtbook.example", "https://courtbook.example/path", "https://u:p@courtbook.example",
    "https://courtbook.example?x=1", "javascript:alert(1)", "not a url"])("SITE_URL %j: 503, nothing claimed", async (v) => {
    if (v === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = v;
    expect((await call(`Bearer ${SECRET}`)).status).toBe(503);
    expect(claimed()).toBe(false);
  });
});

describe("dispatch and retry", () => {
  it("the right secret: sends each pending row once, marks exactly those, links use SITE_URL not the request host", async () => {
    const r = await call(`Bearer ${SECRET}`, "https://evil.example/api/notify/email");
    expect(await r.json()).toEqual({ sent: 2 });
    expect(sent.map((m) => m.to)).toEqual(["a@example.invalid", "b@example.invalid"]);
    expect(sent[0].text).toContain("Open: https://courtbook.example/matches/m-1");
    expect(sent[1].text).toContain("Open: https://courtbook.example/notifications");
    expect(sent.some((m) => m.text.includes("evil.example"))).toBe(false);
    expect(rpc).toHaveBeenCalledWith("mark_notifications_emailed", { p_ids: ["n1", "n2"] });
  });
  it("a failed send is not marked, so the next call retries it; the others are marked once", async () => {
    failFor = new Set(["a@example.invalid"]);
    expect(await (await call(`Bearer ${SECRET}`)).json()).toEqual({ sent: 1 });
    expect(rpc).toHaveBeenCalledWith("mark_notifications_emailed", { p_ids: ["n2"] });
    // next call: the database hands back only the unmarked row
    rpc.mockClear(); failFor = new Set(); pending = pending.filter((n) => n.id === "n1");
    expect(await (await call(`Bearer ${SECRET}`)).json()).toEqual({ sent: 1 });
    expect(rpc).toHaveBeenCalledWith("mark_notifications_emailed", { p_ids: ["n1"] });
  });
  it("every send fails: nothing marked", async () => {
    failFor = new Set(["a@example.invalid", "b@example.invalid"]);
    expect(await (await call(`Bearer ${SECRET}`)).json()).toEqual({ sent: 0 });
    expect(rpc.mock.calls.some(([fn]) => fn === "mark_notifications_emailed")).toBe(false);
  });
  it("nothing pending: no SMTP connection is opened", async () => {
    pending = [];
    expect(await (await call(`Bearer ${SECRET}`)).json()).toEqual({ sent: 0 });
    expect(createTransport).not.toHaveBeenCalled();
  });
});

describe("chat notices carry no chat text (H4): the stored body is never read for them", () => {
  const leaks = ["gate code 4321", "70 123 456", "12 Cedar St", "Karim", "meet at the bar"];
  it.each([
    ["a 0074-style excerpt", "Karim Haddad: gate code 4321"],
    ["text dressed as the safe form", "New message from Karim Haddad: 70 123 456"],
    ["the safe form with a phone number as the name", "New message from 70 123 456"],
    ["a line break and a link", "New message from Karim\nmeet at the bar https://evil.example/x"],
    ["an address on its own", "12 Cedar St"],
    ["empty", ""],
  ])("%s: fixed subject and text, the game link, nothing from the body", async (_label, body) => {
    pending = [{ id: "c1", email: "c@example.invalid", name: "C", body, kind: "match_message", match_id: "m-9" }];
    expect(await (await call(`Bearer ${SECRET}`)).json()).toEqual({ sent: 1 });
    const m = sent[0] as { subject?: string; text: string };
    expect(m.subject).toBe(CHAT_EMAIL_SUBJECT);
    expect(m.text.startsWith(CHAT_EMAIL_LINE)).toBe(true);
    expect(m.text).toContain("Open: https://courtbook.example/matches/m-9");
    for (const w of leaks) { expect(m.subject).not.toContain(w); expect(m.text).not.toContain(w); }
    if (body) expect(m.text).not.toContain(body);
    expect(m.text).not.toContain("evil.example");
    expect(rpc).toHaveBeenCalledWith("mark_notifications_emailed", { p_ids: ["c1"] });
  });
  it("the same email for every chat notice, whatever its body (the body is not an input)", () => {
    const a = emailFor({ id: "1", email: "x", name: null, body: "Karim: secret", kind: "match_message", match_id: "m" }, "https://s.example");
    const b = emailFor({ id: "1", email: "x", name: null, body: "anything else entirely", kind: "match_message", match_id: "m" }, "https://s.example");
    expect(a).toEqual(b);
  });
  it("other kinds keep their stored text, as before", async () => {
    pending = [{ id: "j1", email: "j@example.invalid", name: "J", body: "Rana Khoury joined your match", kind: "player_joined", match_id: "m-2" }];
    await call(`Bearer ${SECRET}`);
    const m = sent[0] as { subject?: string; text: string };
    expect(m.subject).toBe("MatchSlot: Rana Khoury joined your match");
    expect(m.text.startsWith("Rana Khoury joined your match")).toBe(true);
  });
  it("the route builds every email through emailFor (no other place reads the body)", () => {
    const src = readFileSync("src/app/api/notify/email/route.ts", "utf8");
    expect(src).toMatch(/emailFor\(n, site(, langs\.get\(n\.id\) \?\? null)?\)/);   // 0169: the language is the only other argument
    expect(src).not.toMatch(/n\.body/);
  });
});

describe("siteOrigin", () => {
  it("accepts a plain https origin (with or without the trailing slash) and http only for localhost", () => {
    expect(siteOrigin("https://courtbook.example")).toBe("https://courtbook.example");
    expect(siteOrigin("https://courtbook.example/")).toBe("https://courtbook.example");
    expect(siteOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    expect(siteOrigin("http://courtbook.example")).toBeNull();
  });
});

describe("the website no longer starts the fan-out from a browser", () => {
  it.each(["src/app/matches/[id]/MatchChat.tsx", "src/app/matches/[id]/MatchActions.tsx"])("%s does not call /api/notify/email", (f) => {
    expect(readFileSync(f, "utf8")).not.toContain("/api/notify/email");
  });
});

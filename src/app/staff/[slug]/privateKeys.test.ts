import { describe, expect, it, vi } from "vitest";
import { seal, unseal, sessionIdOf, type Binding } from "./privateKeys";

// Review of #441 (12 Dec): a stored search is readable only by the same session, account, club and role
const B: Binding = { u: "user-1", s: "sess-1", k: "club-1", r: "manager" };
describe("private search binding", () => {
  it("reads back for the same session, account, club and role", () => {
    expect(unseal(seal(B, "rana 71"), B)).toBe("rana 71");
  });
  it.each([
    ["sign-out and sign-in again (new session)", { ...B, s: "sess-2" }],
    ["another account in this browser", { ...B, u: "user-2" }],
    ["another club", { ...B, k: "club-2" }],
    ["the role changed or was lowered", { ...B, r: "receptionist" }],
  ])("is unreadable after %s", (_what, other) => {
    expect(unseal(seal(B, "rana 71"), other)).toBeNull();
  });
  it("ignores a tampered, foreign or empty cookie", () => {
    expect(unseal(undefined, B)).toBeNull();
    expect(unseal("not-base64-json", B)).toBeNull();
    expect(unseal(Buffer.from(JSON.stringify({ ...B, v: 5 })).toString("base64url"), B)).toBeNull();
    expect(unseal("rana 71", B)).toBeNull();   // an old, unbound value (before this change)
  });
  it("takes the session id from the access token", async () => {
    const tok = `x.${Buffer.from(JSON.stringify({ session_id: "sess-9", sub: "user-1" })).toString("base64url")}.y`;
    expect(await sessionIdOf({ auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: tok } } })) } })).toBe("sess-9");
    expect(await sessionIdOf({ auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } })).toBe("");
  });
});

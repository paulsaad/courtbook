// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { lastSignIn } = await import("./bearer");
const tok = (c: unknown) => `h.${Buffer.from(JSON.stringify(c)).toString("base64url")}.s`;

describe("lastSignIn: recently_authenticated()'s rule on an accepted token", () => {
  it("the newest whole-number timestamp", () => {
    expect(lastSignIn(tok({ amr: [{ method: "otp", timestamp: 100 }, { method: "oauth", timestamp: 300 }, { timestamp: "200" }] }))).toBe(300);
  });
  it.each([[{}], [{ amr: "otp" }], [{ amr: ["otp"] }], [{ amr: [{ timestamp: "1e9" }, { timestamp: 1.5 }, { timestamp: -1 }, null] }], [{ amr: [{ timestamp: 1234567890123 }] }]])("nothing usable: null (%j)", (c) => {
    expect(lastSignIn(tok(c))).toBeNull();
  });
  it("not a token: null", () => { expect(lastSignIn("x")).toBeNull(); expect(lastSignIn("a.!!.c")).toBeNull(); });
});

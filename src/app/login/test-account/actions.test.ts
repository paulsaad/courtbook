import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
const nav = vi.hoisted(() => ({ redirect: vi.fn((to: string) => { throw new Error(`REDIRECT ${to}`); }) }));
vi.mock("next/navigation", () => ({ redirect: nav.redirect }));
import { testAccountSignIn } from "./actions";

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://pwznauyioqykdwodwpvx.supabase.co", SITE_URL: "https://staging.matchslot.app", STAGING_TEST_ACCOUNT_LOGIN: "on" };
beforeEach(() => { for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); auth.signInWithPassword.mockReset(); });
afterEach(() => vi.unstubAllEnvs());

describe("testAccountSignIn (WS3)", () => {
  it("signs a test account in through Supabase Auth's normal password sign-in, then goes to the staff area", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    await expect(testAccountSignIn(null, form({ email: "device.staff@courtbook.test", password: "correct-horse-1" }))).rejects.toThrow("REDIRECT /staff");
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "device.staff@courtbook.test", password: "correct-horse-1" });
  });
  it("refuses without calling Supabase when the flag is off, on the live database, or on the production address", async () => {
    for (const [k, v] of [["STAGING_TEST_ACCOUNT_LOGIN", ""], ["NEXT_PUBLIC_SUPABASE_URL", "https://lgujfbwunokobjxlvpuf.supabase.co"], ["SITE_URL", "https://matchslot.app"]]) {
      for (const [a, b] of Object.entries(ENV)) vi.stubEnv(a, b);
      vi.stubEnv(k, v);
      expect(await testAccountSignIn(null, form({ email: "device.staff@courtbook.test", password: "correct-horse-1" }))).toEqual({ error: "Couldn't sign in." });
    }
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it("refuses a real person's address without calling Supabase, and answers every refusal the same", async () => {
    expect(await testAccountSignIn(null, form({ email: "paul@gmail.com", password: "correct-horse-1" }))).toEqual({ error: "Couldn't sign in." });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    expect(await testAccountSignIn(null, form({ email: "device.staff@courtbook.test", password: "wrong-password" }))).toEqual({ error: "Couldn't sign in." });
  });
  it("never follows a next address off the site", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    await expect(testAccountSignIn(null, form({ email: "device.staff@courtbook.test", password: "correct-horse-1", next: "//evil.example" }))).rejects.toThrow("REDIRECT /");
  });
});

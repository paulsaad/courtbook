// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

let user: { id: string } | null = { id: "acct-a" };
let answer: { data: unknown; error: unknown } = { data: null, error: null };
const rpc = vi.fn(async () => answer);
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) }, rpc }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock("@/app/profile/DeleteAccount", () => ({ default: ({ keptHref }: { keptHref?: string }) => <div data-testid="delete-account">{keptHref}</div> }));
const Page = (await import("./page")).default;
const { PENDING_TITLE, PENDING_TEXT } = await import("@/lib/deletion/copy");

afterEach(() => cleanup());
beforeEach(() => { user = { id: "acct-a" }; answer = { data: null, error: null }; rpc.mockClear(); });

describe("/account-pending (draft 128)", () => {
  it("signed out: to sign-in", async () => {
    user = null;
    await expect(Page()).rejects.toThrow("REDIRECT /login?next=/profile");
  });
  it("no request: back to the profile", async () => {
    await expect(Page()).rejects.toThrow("REDIRECT /profile");
    expect(rpc).toHaveBeenCalledWith("my_account_deletion");   // the only call: allowlisted
  });
  it("a pending request: the page, with DeleteAccount going to the profile once kept", async () => {
    answer = { data: { status: "requested", requested_at: "2026-12-28T10:00:00Z", closed: false }, error: null };
    render(await Page());
    expect(screen.getByRole("heading", { name: PENDING_TITLE })).toBeTruthy();
    expect(screen.getByText(PENDING_TEXT)).toBeTruthy();
    expect(screen.getByTestId("delete-account").textContent).toBe("/profile");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("a closed account: DeleteAccount is shown too (it signs this account out, as on the profile)", async () => {
    answer = { data: { status: "closing", closed: true }, error: null };
    render(await Page());
    expect(screen.getByTestId("delete-account")).toBeTruthy();
  });
  it("a failed status read is a failed page, never 'no request'", async () => {
    answer = { data: null, error: { code: "500", message: "x" } };
    await expect(Page()).rejects.toThrow("Couldn't load your account");
  });
});

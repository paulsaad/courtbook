// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ACCOUNT_CHANGED_AFTER, SESSION_UNKNOWN } from "@/lib/deletion/copy";
let id: string | null = "a", broken = false, stuck = false;
const signOut = vi.fn(async (_o?: unknown) => { if (!stuck) id = null; return { error: null }; });
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut, getSession: async () => { if (broken) throw new Error("x"); return { data: { session: id ? { user: { id } } : null }, error: null }; } } }) }));
const PendingSignOut = (await import("./PendingSignOut")).default;
const assign = vi.fn();
beforeEach(() => { id = "a"; broken = false; stuck = false; signOut.mockClear(); assign.mockReset(); Object.defineProperty(window, "location", { value: { assign }, writable: true }); });
afterEach(cleanup);
const press = () => { render(<PendingSignOut account="a" />); fireEvent.click(screen.getByText("Sign out")); };
describe("Sign out on /account-pending", () => {
  it("this browser only, then the home page", async () => { press(); await waitFor(() => expect(assign).toHaveBeenCalledWith("/")); expect(signOut).toHaveBeenCalledWith({ scope: "local" }); });
  it("another account signed in since: left alone, and said", async () => { id = "b"; press(); expect(await screen.findByText(ACCOUNT_CHANGED_AFTER)).toBeTruthy(); expect(signOut).not.toHaveBeenCalled(); expect(assign).not.toHaveBeenCalled(); });
  it("already signed out: the home page", async () => { id = null; press(); await waitFor(() => expect(assign).toHaveBeenCalledWith("/")); expect(signOut).not.toHaveBeenCalled(); });
  it("an unreadable session, or one that stays: said, never claimed as done", async () => {
    broken = true; press(); expect(await screen.findByText(SESSION_UNKNOWN)).toBeTruthy(); cleanup();
    broken = false; stuck = true; press(); expect(await screen.findByText(SESSION_UNKNOWN)).toBeTruthy(); expect(assign).not.toHaveBeenCalled();
  });
});

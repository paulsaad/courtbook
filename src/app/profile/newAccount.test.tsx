// @vitest-environment jsdom
/**
 * Review of #235 (4 Dec), blocker: a newly registered account with no name must reach Delete account and Sign out (the
 * under-18 screen links to Profile, Account settings), whatever the age policy. And the approved onboarding: nothing is
 * required at sign-up; the name is asked only for an activity (name-only step with Not now and Sign out), then the
 * person returns to that page and acts themselves.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const nav = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
const db = vi.hoisted(() => ({ updates: [] as unknown[], rpcs: [] as string[] }));
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    // the signed-in account's session (the deletion section's opening read is bound to it, 28 Dec)
    auth: { getUser: async () => ({ data: { user: { id: "new" } } }), getSession: async () => ({ data: { session: { user: { id: "new" }, access_token: "tok-new" } } }) },
    from: () => ({ update: (v: unknown) => ({ eq: async () => { db.updates.push(v); return { error: null }; } }) }),
    rpc: (fn: string) => {
      db.rpcs.push(fn);
      const answer = Promise.resolve({ data: null, error: null });
      return Object.assign(answer, { setHeader: () => answer });   // a real client's builder can carry the token
    },
  }),
}));
import ProfileForm from "./ProfileForm";
import MatchActions from "@/app/matches/[id]/MatchActions";

afterEach(() => { cleanup(); nav.replace.mockClear(); db.updates = []; db.rpcs = []; });
const manage = { staffHref: null, isAdmin: false, isCoach: false, email: "new@example.com" };
const blank = { name: "", phone: "", level: "", sports: [], email_notifications: true };
const newAccount = (asked = false, next = "/") => render(<ProfileForm initial={blank} next={next} firstTime asked={asked} sports={[]} manage={manage} levels={{}} />);

describe("a newly registered account with no name", () => {
  it("sees Profile with Sign out and Account settings (the #account target, always rendered), including Delete account", async () => {
    newAccount();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(document.getElementById("account")).toBeTruthy();
    await waitFor(() => expect(document.getElementById("delete-account")?.textContent).toBe("Delete account"));
    expect(document.getElementById("account")!.contains(document.getElementById("delete-account"))).toBe(true);
    expect(screen.getByRole("button", { name: "Delete my account…" })).toBeTruthy();
    expect(screen.queryByText("What should players call you?")).toBeNull();   // no form forced on them
    expect(screen.getByRole("button", { name: "Add your name" })).toBeTruthy();   // optional
  });

  it("the profile page opens the name step only when an activity asked for it (a next address)", async () => {
    const src = (await import("node:fs")).readFileSync("src/app/profile/page.tsx", "utf8");
    expect(src).toMatch(/asked=\{!!next\}/);
    expect((await import("node:fs")).readFileSync("src/app/age/AgeForm.tsx", "utf8")).toMatch(/href="\/profile#account"/);   // no next: Profile itself, at Account settings
  });
});

describe("name step (asked for an activity)", () => {
  it("asks for the name only, with Not now and Sign out; saving goes back to the activity without acting", async () => {
    newAccount(true, "/matches/m1");
    expect(screen.getByText("What should players call you?")).toBeTruthy();
    expect(screen.queryByLabelText(/Contact phone/)).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" }).closest("form")?.getAttribute("action")).toBe("/auth/signout");
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: " Rana " } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/matches/m1"));
    expect(db.updates).toEqual([{ name: "Rana" }]);
    expect(db.rpcs).toEqual([]);   // no join_match or anything else on their behalf
  });
  it("Skip for now goes back to the activity with nothing saved", () => {
    newAccount(true, "/club/batroun/matches");
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(nav.replace).toHaveBeenCalledWith("/club/batroun/matches");
    expect(db.updates).toEqual([]);
  });
});

describe("joining a game asks for the name at that moment", () => {
  const m = { match_id: "m1", status: "open", join_mode: "open", my_status: null, i_organize: false, joined: 1, players_needed: 4 } as never;
  it("no name: a link to the name step that returns to this game, no Join button", () => {
    render(<MatchActions m={m} participants={[]} hasName={false} />);
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
    expect(screen.getByText("Add your name to join").getAttribute("href")).toBe("/profile?next=%2Fmatches%2Fm1");
  });
  it("with a name: Join as before", () => {
    render(<MatchActions m={m} participants={[]} hasName />);
    expect(screen.getByRole("button", { name: "Join" })).toBeTruthy();
  });
});

describe("chat asks for the name too (a member whose profile has no name)", () => {
  Element.prototype.scrollIntoView = vi.fn();
  it("no name: no message box; a link to the name step that returns to this game", async () => {
    const { default: MatchChat } = await import("@/app/matches/[id]/MatchChat");
    render(<MatchChat matchId="m1" meId="new" tz="Asia/Beirut" initial={[]} finished={false} hidden={false} hasName={false} />);
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(screen.getByText("Add your name to chat").getAttribute("href")).toBe("/profile?next=%2Fmatches%2Fm1");
  });
  it("with a name: the message box as before", async () => {
    const { default: MatchChat } = await import("@/app/matches/[id]/MatchChat");
    render(<MatchChat matchId="m1" meId="new" tz="Asia/Beirut" initial={[]} finished={false} hidden={false} hasName />);
    expect(screen.getByLabelText("Message")).toBeTruthy();
  });
});

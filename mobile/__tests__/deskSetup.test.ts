/** WS10/WS11 (pilot campaign): setup checklist words; no owner is said plainly, never guessed. */
import { setupLines, NO_OWNER_TEXT } from "../lib/desk/setup";
const items = [{ item: "name", ok: true, detail: null }, { item: "hours", ok: false, detail: "opening hours are shorter than the shortest booking" }, { item: "contact", ok: false, detail: "add a phone number players can call" }];
describe("setup lines", () => {
  it("the server's items in words; hours are changed on the phone, everything else on the website", () => {
    const l = setupLines(items, [{ profile_id: "a", name: "A", email: null, role: "owner" }], true);
    expect(l.find((x) => x.key === "hours")).toMatchObject({ ok: false, where: "phone" });
    expect(l.find((x) => x.key === "contact")).toMatchObject({ ok: false, where: "website" });
    expect(l.find((x) => x.key === "owner")).toMatchObject({ ok: true });
    expect(l.find((x) => x.key === "published")).toMatchObject({ ok: true });
  });
  it("no owner: said, with who fixes it; the team not read: unknown, not 'no owner'", () => {
    expect(setupLines(items, [{ profile_id: "a", name: "A", email: null, role: "manager" }], false).find((x) => x.key === "owner")).toMatchObject({ ok: false });
    expect(setupLines(items, null, false).find((x) => x.key === "owner")).toMatchObject({ ok: null, detail: "couldn't read the team" });
    expect(NO_OWNER_TEXT).toMatch(/MatchSlot assigns the first owner/);
  });
  it("photos are never claimed either way", () => {
    expect(setupLines([], [], true).find((x) => x.key === "photos")?.ok).toBeNull();
  });
});

describe("onboarding lines (draft 0153)", () => {
  const { onboardingLines, STATE_WORDS } = require("../lib/desk/setup") as typeof import("../lib/desk/setup");
  it("required and missing first; recommended marked; hours items change on the phone", () => {
    const l = onboardingLines([{ item: "photos", required: false, ok: false, detail: "a cover photo" }, { item: "name", required: true, ok: true, detail: null },
      { item: "owner", required: true, ok: false, detail: "assign the first owner" }, { item: "weekly_schedule", required: false, ok: true, detail: null }]);
    expect(l.map((x) => x.key)).toEqual(["owner", "name", "photos", "weekly_schedule"]);
    expect(l.find((x) => x.key === "weekly_schedule")?.where).toBe("phone");
    expect(Object.keys(STATE_WORDS)).toEqual(["draft", "incomplete", "ready_for_review", "approved", "published", "unpublished"]);
  });
});

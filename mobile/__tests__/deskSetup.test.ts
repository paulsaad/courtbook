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

describe("website link and summary (pilot review item 7)", () => {
  const { websiteFor, setupSummary, onboardingLines } = require("../lib/desk/setup") as typeof import("../lib/desk/setup");
  it("staging build → staging website; live build → matchslot.app; unknown build or odd slug → no link", () => {
    expect(websiteFor("cedars", "setup", "app.matchslot.mobile.staging")).toBe("https://staging.matchslot.app/staff/cedars/setup");
    expect(websiteFor("cedars", "setup", "app.matchslot.mobile")).toBe("https://matchslot.app/staff/cedars/setup");
    expect(websiteFor("cedars", "setup", "com.example.other")).toBeNull();
    expect(websiteFor("../admin", "setup", "app.matchslot.mobile")).toBeNull();
  });
  it("missing required first, recommended apart, in-place only counted", () => {
    const s = setupSummary(onboardingLines([{ item: "owner", required: true, ok: false, detail: null }, { item: "photos", required: false, ok: false, detail: null }, { item: "name", required: true, ok: true, detail: null }]));
    expect([s.missing.map((x) => x.key), s.recommended.map((x) => x.key), s.done]).toEqual([["owner"], ["photos"], 1]);
  });
  it("the settings screen offers the setup section and the website link only to managers and owners", () => {
    const src = require("fs").readFileSync(require("path").join(__dirname, "../app/desk/settings.tsx"), "utf8") as string;
    const i = src.indexOf("{manager ? ("), j = src.indexOf("setup-website");
    expect(i).toBeGreaterThan(0); expect(j).toBeGreaterThan(i);
    expect(src).toMatch(/const manager = offers\(club\.rank, "settings_edit"\)/);
  });
});

describe("review round 2, item 6: publication, approval and setup completeness are separate", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { setupStatus, STATE_WORDS } = require("../lib/desk/setup") as typeof import("../lib/desk/setup");
  it("a published club with missing items: visible yes, approved yes, setup incomplete, and a warning (no contradiction)", () => {
    const s = setupStatus("published", 2, 14);
    expect(s).toEqual({ visible: "Visible to players: yes", approval: "Approved by MatchSlot: yes", setup: "Setup: 2 required items missing · 14 in place", warning: expect.stringMatching(/^Players can see this club, but 2 required items are missing/) });
  });
  it("never claims bookability (the database decides at booking time)", () => {
    for (const st of Object.keys(STATE_WORDS)) for (const m of [0, 1, 3]) expect(JSON.stringify(setupStatus(st, m, 5))).not.toMatch(/bookable/i);
    expect(Object.values(STATE_WORDS).join(" ")).not.toMatch(/bookable/i);
  });
  it("each state reads consistently", () => {
    expect(setupStatus("draft", 5, 1)).toMatchObject({ visible: "Visible to players: no", approval: "Approved by MatchSlot: not yet", warning: null });
    expect(setupStatus("ready_for_review", 0, 9)).toMatchObject({ approval: "Approved by MatchSlot: not yet (ready for review)", setup: "Setup: complete (9 in place)" });
    expect(setupStatus("approved", 0, 9)).toMatchObject({ visible: "Visible to players: no", approval: "Approved by MatchSlot: yes" });
    expect(setupStatus("unpublished", 1, 8).visible).toMatch(/hidden for now/);
    expect(setupStatus("unpublished", 1, 8).warning).toBeNull();
    expect(setupStatus("published", 0, 10).warning).toBeNull();
  });
});

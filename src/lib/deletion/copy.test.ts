import { describe, expect, it } from "vitest";
import { CLOSED_TEXT, CLOSED_TITLE, CONFIRM_EFFECTS, CONFIRM_TEXT } from "./copy";

describe("approved closed wording (Paul, 23 Nov)", () => {
  it("title and first sentence read exactly as approved", () => {
    expect(`${CLOSED_TITLE} ${CLOSED_TEXT}`.startsWith("Your account is closed. We're processing the deletion of your data.")).toBe(true);
  });
});

describe("what is deleted is described in full (M14 data included)", () => {
  it("the confirmation names favourite clubs and saved playing areas", async () => {
    const { CONFIRM_TEXT } = await import("./copy");
    expect(CONFIRM_TEXT).toMatch(/favourite clubs, saved playing areas/);
  });
});

describe("CONFIRM_TEXT", () => {
  it("is the intro followed by CONFIRM_EFFECTS, word for word (written out for the app's word-for-word test)", () => {
    expect(CONFIRM_TEXT).toBe("You'll be signed out straight away and can't undo this. " + CONFIRM_EFFECTS);
  });
});

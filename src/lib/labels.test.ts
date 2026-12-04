import { describe, expect, it } from "vitest";
import { codeLabel, codeList, defaultLength, nextHeading, sportLabel, sportList, sportsInOrder } from "./labels";

describe("codes shown as words on player screens", () => {
  it("sports and levels get a capital first letter", () => {
    expect(codeLabel("padel")).toBe("Padel");
    expect(codeLabel("beginner")).toBe("Beginner");
    expect(codeLabel("other")).toBe("Other");
  });
  it("a code of two words (a sport added later)", () => expect(codeLabel("table_tennis")).toBe("Table tennis"));
  it("lists", () => {
    expect(codeList(["padel", "tennis"])).toBe("Padel, Tennis");
    expect(codeList(["beginner", "intermediate"])).toBe("Beginner, Intermediate");
    expect(codeList([])).toBe("");
    expect(codeList(null)).toBe("");
  });
  it("empty stays empty", () => {
    expect(codeLabel("")).toBe("");
    expect(codeLabel(null)).toBe("");
  });
});

describe("Home heading over the next item (matches the app's 'Your next booking')", () => {
  it("a court booking", () => expect(nextHeading("booking")).toBe("Your next booking"));
  it("a match", () => expect(nextHeading("match")).toBe("Your next game"));
});

describe("a new booking selection starts at 1 h wherever the club allows it (Paul, 26 Nov; the app does the same)", () => {
  it("1 h allowed", () => { expect(defaultLength([30, 60, 90], 30)).toBe(60); expect(defaultLength([60, 90, 120], 60)).toBe(60); });
  it("minimum above 1 h: the shortest", () => expect(defaultLength([90, 120], 90)).toBe(90));
  it("1 h not offered here (e.g. only 30 min free): the shortest", () => expect(defaultLength([30], 30)).toBe(30));
  it("nothing allowed: the fallback", () => expect(defaultLength([], 60)).toBe(60));
});

describe("sport lists: alphabetical, \"Other\" always last (Paul, 29 Nov)", () => {
  const rows = ["Other", "Volleyball", "Padel", "Football", "Badminton", "Tennis", "Squash", "Basketball"]
    .map((name_en) => ({ code: name_en.toLowerCase(), name_en }));
  it("puts Other after Volleyball, never between Football and Padel", () => {
    expect(sportsInOrder(rows).map((r) => r.name_en)).toEqual(
      ["Badminton", "Basketball", "Football", "Padel", "Squash", "Tennis", "Volleyball", "Other"]);
  });
  it("keeps Other last wherever it starts, and does not change the input", () => {
    const first = [{ code: "other", name_en: "Other" }, { code: "tennis", name_en: "Tennis" }, { code: "padel", name_en: "Padel" }];
    expect(sportsInOrder(first).map((r) => r.code)).toEqual(["padel", "tennis", "other"]);
    expect(first[0].code).toBe("other");
  });
  it("sorts a row without a name by its code's label; empty stays empty", () => {
    expect(sportsInOrder([{ code: "table_tennis" }, { code: "badminton", name_en: "Badminton" }]).map((r) => r.code)).toEqual(["badminton", "table_tennis"]);
    expect(sportsInOrder(null)).toEqual([]);
  });
});

describe("sportLabel / sportList (F15: catalogue names everywhere, never a bare code)", () => {
  it("the catalogue's name when known: an admin's rename shows", () => {
    expect(sportLabel("padel", "Padel tennis")).toBe("Padel tennis");
    expect(sportLabel("beach_volleyball", "Beach volleyball")).toBe("Beach volleyball");
  });
  it("a sport missing from the list (deactivated, or loaded active-only) still reads properly", () => {
    expect(sportLabel("table_tennis", undefined)).toBe("Table tennis");
    expect(sportLabel("beach_volleyball", null)).toBe("Beach volleyball");
    expect(sportLabel("padel", "  ")).toBe("Padel");
    expect(sportLabel("other")).toBe("Other");
  });
  it("lists use the names, falling back per sport", () => {
    expect(sportList(["padel", "table_tennis"], new Map([["padel", "Padel"]]))).toBe("Padel, Table tennis");
    expect(sportList(null)).toBe("");
  });
});

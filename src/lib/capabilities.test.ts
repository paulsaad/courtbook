import { describe, expect, it } from "vitest";
import { courtSports, gameSports, lessonSports } from "./refData";

describe("activity capabilities on the website (M11/M14)", () => {
  const cat = [
    { code: "padel", has_courts: true, has_lessons: true, has_games: true },
    { code: "yoga", has_courts: false, has_lessons: true, has_games: false },
    { code: "swimming", has_courts: true, has_lessons: true, has_games: false },
    { code: "tennis" },   // a database before the activities stage: no flags, everything as today
  ];
  it("court screens offer only court activities; lessons only coaching ones; games only game ones", () => {
    expect(courtSports(cat).map((s) => s.code)).toEqual(["padel", "swimming", "tennis"]);
    expect(lessonSports(cat).map((s) => s.code)).toEqual(["padel", "yoga", "swimming", "tennis"]);
    expect(gameSports(cat).map((s) => s.code)).toEqual(["padel", "tennis"]);
  });
});

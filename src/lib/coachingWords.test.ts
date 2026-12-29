import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { friendlyError } from "./types";

// The coach workspace and My lessons word every refusal through friendlyError (src/lib/types.ts, copied byte for byte to
// the app's @shared/types). CR-3 (0163, development) adds three refusals; their words are the app's coach screens'.
describe("CR-3 refusals on the website (coach workspace, client linking, simultaneous group changes)", () => {
  it("client_time_taken: the coach's words, naming no other coach", () => {
    expect(friendlyError("client_time_taken")).toBe("This player already has a lesson with another coach at that time. Choose another time, or leave them out.");
  });
  it("link_time_taken: the player's words when a link would clash; never the generic error", () => {
    expect(friendlyError("link_time_taken")).toMatch(/^You can't link to this coach yet/);
  });
  it("a Postgres deadlock (two simultaneous changes to the same players' lessons): a retry, never 'Something went wrong'", () => {
    expect(friendlyError("deadlock detected")).toBe("Someone changed these lessons at the same moment, so nothing was saved. Try again.");
  });
  it("the older coaching words are unchanged (lesson_overlap, stale_lesson, lesson_full)", () => {
    expect(friendlyError("lesson_overlap")).toBe("This time overlaps another of your lessons.");
    expect(friendlyError("stale_lesson")).toMatch(/changed in the meantime/);
    expect(friendlyError("lesson_full")).toBe("This lesson is full.");
  });
  // on the integration branch the app's coach words exist: the three must be the same text
  const APP = "mobile/lib/coach/contract.ts";
  it.runIf(existsSync(APP) && readFileSync(APP, "utf8").includes("client_time_taken"))("the same words as the app's coach screens", () => {
    const src = readFileSync(APP, "utf8");
    const word = (k: string) => new RegExp(`\\n\\s+${k}: "([^"]+)"`).exec(src)?.[1];
    expect(friendlyError("client_time_taken")).toBe(word("client_time_taken"));
    expect(friendlyError("link_time_taken")).toBe(word("link_time_taken"));
    expect(friendlyError("deadlock detected")).toBe(word("try_again"));
    expect(friendlyError("place_unavailable")).toBe(word("place_unavailable"));   // 0173
  });
});

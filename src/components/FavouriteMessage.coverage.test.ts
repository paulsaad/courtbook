import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every component that draws a favourite heart also shows its message (2 Dec): on the club page and Home's "Your clubs"
 *  a refused or unconfirmed tap used to flip back without a word, because only Courts rendered FavouriteMessage. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

describe("favourite hearts are never silent", () => {
  it("every file that renders <FavouriteHeart also renders <FavouriteMessage", () => {
    const users = files("src").filter((p) => !p.endsWith("FavouriteHeart.tsx") && /<FavouriteHeart\b/.test(readFileSync(p, "utf8")));
    expect(users.length).toBeGreaterThanOrEqual(3);
    const silent = users.filter((p) => !/<FavouriteMessage\b/.test(readFileSync(p, "utf8")));
    expect(silent).toEqual([]);
  });
});

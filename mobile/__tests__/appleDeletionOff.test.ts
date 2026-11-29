/**
 * E1 stays OFF until its production activation checks have passed (docs/m5/apple-revocation.md, "Production
 * activation", review 29 Nov). Nothing in the repository may switch the app's Apple deletion path on. The activation
 * PR removes this test together with the evidence; until then, any profile, workflow or script setting the switch fails here.
 */
declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const __dirname: string;
const fs = require("fs") as { readFileSync: (p: string, e: string) => string; readdirSync: (p: string) => string[]; existsSync: (p: string) => boolean };
const path = require("path") as { join: (...p: string[]) => string };
const root = path.join(__dirname, "../..");

function files(dir: string, ext: RegExp): string[] {
  const d = path.join(root, dir);
  return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => ext.test(f)).map((f) => path.join(d, f)) : [];
}

describe("E1 Apple deletion switch is off everywhere", () => {
  const sources = [
    path.join(root, "mobile/eas.json"),
    path.join(root, "mobile/app.json"),
    ...files(".github/workflows", /\.ya?ml$/),
    ...files(".github/scripts", /\.(sh|py|mjs|js)$/),
    ...files("mobile/scripts", /\.(sh|py|mjs|js)$/),
  ];
  it("no build profile, workflow or script sets EXPO_PUBLIC_APPLE_DELETION", () => {
    expect(sources.length).toBeGreaterThan(5);
    for (const f of sources) expect([f, fs.readFileSync(f, "utf8").includes("EXPO_PUBLIC_APPLE_DELETION")]).toEqual([f, false]);
  });
  it("the app takes the Apple path only for the exact value \"1\"", () => {
    const { appleDeletionOn } = require("../lib/appleDeletion");
    const apple = { identities: [{ provider: "apple" }] };
    expect(appleDeletionOn(undefined, "ios", apple)).toBe(false);
    expect(appleDeletionOn("true", "ios", apple)).toBe(false);
    expect(appleDeletionOn("1", "android", apple)).toBe(false);
    expect(appleDeletionOn("1", "ios", { identities: [{ provider: "email" }] })).toBe(false);
    expect(appleDeletionOn("1", "ios", apple)).toBe(true);
  });
});

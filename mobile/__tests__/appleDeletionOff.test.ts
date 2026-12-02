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
  // Review 30 Nov: a script may NAME the switch (eas-app-env.sh refuses an EAS environment that sets it); what fails is
  // any file that SETS it to the value that switches it on. Test files of those scripts are not build inputs.
  const SETS_ON = /EXPO_PUBLIC_APPLE_DELETION["']?\s*[:=]\s*["']?1(?![0-9])/;
  it("no build profile, workflow or script sets EXPO_PUBLIC_APPLE_DELETION", () => {
    expect(sources.length).toBeGreaterThan(5);
    for (const f of sources.filter((x) => !/\.test\.[a-z]+$/.test(x))) expect([f, SETS_ON.test(fs.readFileSync(f, "utf8"))]).toEqual([f, false]);
  });
  it("the check catches every way of setting it on", () => {
    for (const on of ['"EXPO_PUBLIC_APPLE_DELETION": "1"', "EXPO_PUBLIC_APPLE_DELETION: '1'", "EXPO_PUBLIC_APPLE_DELETION=1", "EXPO_PUBLIC_APPLE_DELETION: 1"]) expect([on, SETS_ON.test(on)]).toEqual([on, true]);
    for (const off of ['blocked="EXPO_PUBLIC_E2E EXPO_PUBLIC_APPLE_DELETION"', "EXPO_PUBLIC_APPLE_DELETION=10", "unset EXPO_PUBLIC_APPLE_DELETION"]) expect([off, SETS_ON.test(off)]).toEqual([off, false]);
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

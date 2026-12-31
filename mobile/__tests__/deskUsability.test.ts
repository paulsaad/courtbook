/**
 * Review round 2 (11 Dec, item 6): usability rules of the club workspace, checked on the source of every desk screen
 * (no emulator is available here; the device rows K8/C* of DEVICE-ACCEPTANCE-090.md check the result on phones).
 * - every Pressable has an accessibility role and label (or is explicitly not accessible, e.g. a backdrop);
 * - every TextInput has an accessibility label;
 * - every screen with a text field scrolls with the keyboard: keyboardShouldPersistTaps="handled" (a tap on a button
 *   while typing is not swallowed) and automaticallyAdjustKeyboardInsets (iOS: the field is not hidden by the keyboard);
 * - customer and staff names are never cut to one line (reception identifies people by them; large text).
 */
import fs from "fs";
import path from "path";

const root = path.join(__dirname, "..");
const files = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx$/.test(e.name) ? [path.join(dir, e.name)] : []));
const desk = [...files("app/desk"), ...files("components/desk")];
function tags(src: string, name: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(new RegExp(`<${name}\\b`, "g"))) {
    let i = m.index! + m[0].length, d = 0;
    for (; i < src.length; i++) { const c = src[i]; if (c === "{") d++; else if (c === "}") d--; else if (c === ">" && d === 0) break; }
    out.push(src.slice(m.index!, i));
  }
  return out;
}

describe("club workspace usability (source audit)", () => {
  it("covers the desk screens", () => { expect(desk.length).toBeGreaterThan(25); });
  it.each(desk)("%s: pressables have a role and a label", (f) => {
    for (const t of tags(fs.readFileSync(path.join(root, f), "utf8"), "Pressable"))
      expect(t.includes("accessible={false}") || (t.includes("accessibilityRole") && t.includes("accessibilityLabel"))).toBe(true);
  });
  it.each(desk)("%s: text fields have a label", (f) => {
    for (const t of tags(fs.readFileSync(path.join(root, f), "utf8"), "TextInput")) expect(t).toMatch(/accessibilityLabel/);
  });
  const withInputs = desk.filter((f) => f.startsWith("app/") && /<TextInput\b|<BookingHistory\b|<BookingNotes\b/.test(fs.readFileSync(path.join(root, f), "utf8")));
  it("the screens with text fields are the expected ones", () => {
    expect(withInputs.sort()).toEqual(["app/desk/(ws)/find.tsx", "app/desk/booking/[id].tsx", "app/desk/close.tsx", "app/desk/hours.tsx", "app/desk/join.tsx",
      "app/desk/money.tsx", "app/desk/reports.tsx", "app/desk/team.tsx", "app/desk/walk-in.tsx"]);
  });
  it.each(withInputs)("%s: scrolling works with the keyboard open", (f) => {
    const sv = tags(fs.readFileSync(path.join(root, f), "utf8"), "ScrollView");
    expect(sv.length).toBeGreaterThan(0);
    for (const t of sv) { expect(t).toMatch(/keyboardShouldPersistTaps="handled"/); expect(t).toMatch(/automaticallyAdjustKeyboardInsets/); }
  });
  it("customer and staff names are not cut to one line", () => {
    for (const f of desk) for (const t of tags(fs.readFileSync(path.join(root, f), "utf8"), "Text"))
      if (/numberOfLines=\{1\}/.test(t)) expect(fs.readFileSync(path.join(root, f), "utf8")).not.toMatch(new RegExp(`${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}>\\{(r\\.customer|m\\.name|l\\.who|who)`));
  });
});

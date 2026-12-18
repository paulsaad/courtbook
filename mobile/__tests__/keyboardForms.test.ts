/**
 * 18 Dec (WS4): the app draws edge to edge, so Android does not resize the window for the on-screen keyboard
 * (components/KeyboardAware.tsx). Every screen that scrolls and takes typing must sit inside KeyboardAware, or its lower
 * fields and its Save button end up under the keyboard. automaticallyAdjustKeyboardInsets alone is iOS only.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

const ROOT = join(__dirname, "..");
const files = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? files(p) : /\.tsx$/.test(f) ? [p] : [];
});
// a search box at the very top of a list: never covered by the keyboard
const TOP_SEARCH_ONLY = ["app/(tabs)/courts.tsx", "app/coaches/index.tsx"];

it("every screen with a ScrollView and text input is inside KeyboardAware", () => {
  const missing = files("app").filter((p) => {
    const s = readFileSync(join(ROOT, p), "utf8");
    const typing = /<(Field|TextInput|TimeField)\b/.test(s);
    const scrolls = /<ScrollView\b/.test(s);
    return typing && scrolls && !TOP_SEARCH_ONLY.includes(p) && !/<KeyboardAware\b/.test(s);
  });
  expect(missing).toEqual([]);
});

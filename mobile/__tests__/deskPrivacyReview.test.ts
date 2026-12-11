/**
 * Pilot review item 9 (11 Dec): what club data can stay on the phone, and for how long. Static checks over the code
 * that would have to change for any of it to leak; behaviour is covered by deskNotes, deskCustomers, crash, payments.
 */
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
const root = join(__dirname, "..");
const read = (f: string) => readFileSync(join(root, f), "utf8");
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(join(root, d))) { const p = join(d, f); if (statSync(join(root, p)).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p); } };
["app/desk", "components/desk", "lib/desk"].forEach(walk);

it("only the walk-in recovery store and the payment recovery store write to the phone's storage in club mode", () => {
  const writers = files.filter((f) => /AsyncStorage|SecureStore|durableWrite\(|\.setItem\(/.test(read(f))).sort();
  // context.tsx defines the walk-in store (deskKV) and the payment store (paymentKV); walkIn.ts writes only through deskKV
  expect(writers).toEqual(["lib/desk/context.tsx", "lib/desk/durableStore.ts", "lib/desk/payments.ts"].sort());
});
it("payment recovery records carry no name, phone, note or customer: only booking, amount, method, seen figures, time", () => {
  const w = read("lib/desk/payments.ts").match(/list\.map\(\(\{([^}]*)\}\)/)?.[1] ?? "";
  expect(w.split(",").map((s) => s.trim()).sort()).toEqual(["at", "booking", "cents", "id", "method", "rev", "seen", "tries"]);
});
it("a walk-in's guest name and phone are forgotten when the account changes or signs out", () => {
  expect(read("lib/desk/context.tsx")).toMatch(/prev\.current !== account\) \{[\s\S]{0,120}forgetAllWalkIns\(deskKV\)/);
  expect(read("lib/desk/context.tsx")).toMatch(/qc\.removeQueries\(\{ queryKey: \["desk"\] \}\)/);
});
it("notes, customers, payment history and money rows are never written to storage (memory only)", () => {
  for (const f of ["components/desk/BookingNotes.tsx", "components/desk/CustomerResults.tsx", "components/desk/BookingHistory.tsx", "components/desk/DayList.tsx", "components/desk/DayStatus.tsx", "lib/desk/notes.ts", "lib/desk/history.ts", "lib/desk/dayList.ts"]) {
    expect([f, /AsyncStorage|SecureStore|durableWrite|setItem/.test(read(f))]).toEqual([f, false]);
  }
});
it("no react-query cache is persisted to disk anywhere in the app", () => {
  const all: string[] = []; const w2 = (d: string) => { for (const f of readdirSync(join(root, d))) { const p = join(d, f); if (statSync(join(root, p)).isDirectory()) w2(p); else if (/\.tsx?$/.test(f)) all.push(p); } };
  ["app", "components", "lib"].forEach(w2);
  expect(all.filter((f) => /persistQueryClient|createAsyncStoragePersister|createSyncStoragePersister/.test(read(f)))).toEqual([]);
});

describe("final review, privacy D3: permanent free text is announced as permanent", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fsx = require("fs"), px = require("path");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PERMANENT_TEXT } = require("../lib/desk/history");
  it("the void reason and the drawer note say they are kept permanently, and ask for no names or phone numbers", () => {
    expect(PERMANENT_TEXT).toMatch(/permanently/); expect(PERMANENT_TEXT).toMatch(/names or phone numbers/);
    for (const f of ["components/desk/BookingHistory.tsx", "app/desk/money.tsx"]) expect(fsx.readFileSync(px.join(__dirname, "..", f), "utf8")).toMatch(/\{PERMANENT_TEXT\}/);
  });
});

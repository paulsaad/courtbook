/**
 * WS17 (pilot campaign): every club read on a desk screen is keyed by account, source and club (deskKey), so an answer
 * for another account or club can never be served from the cache — including the new pilot screens (customers,
 * history, voids, setup, dashboard lines, list view). Only the context and the club entry build their own keys.
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
const root = join(__dirname, "..");
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p.slice(root.length + 1)); } };
["app/desk", "components/desk", "lib/desk"].forEach((d) => walk(join(root, d)));
it("no desk file builds a raw query key except the context and the club entry", () => {
  const raw = files.filter((f) => /queryKey:\s*\[/.test(readFileSync(join(root, f), "utf8")));
  expect(raw.sort()).toEqual(["components/desk/ClubEntry.tsx", "lib/desk/context.tsx"]);
});
it("the pilot screens use useQuery only through deskKey", () => {
  for (const f of ["components/desk/CustomerResults.tsx", "components/desk/BookingHistory.tsx", "components/desk/DayStatus.tsx", "app/desk/settings.tsx", "app/desk/(ws)/calendar.tsx"]) {
    const s = readFileSync(join(root, f), "utf8");
    const uses = (s.match(/useQuery\(\{/g) ?? []).length, keyed = (s.match(/useQuery\(\{\s*queryKey: deskKey\(/g) ?? []).length;
    expect([f, keyed]).toEqual([f, uses]);
  }
});

// Route inventory (read-only): every expo-router screen with the states it handles in its own source, how it is reached
// (tab, link in the app, deep link) and which tests render it. Evidence for the route-by-route audit; it does not
// prove behaviour (the tests it lists do). node scripts/route-audit.mjs [--json]
import fs from "node:fs"; import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const routes = walk(path.join(root, "app")).filter((f) => f.endsWith(".tsx") && !path.basename(f).startsWith("_"));
const srcFiles = [...walk(path.join(root, "app")), ...walk(path.join(root, "components")), ...walk(path.join(root, "lib"))].filter((f) => /\.tsx?$/.test(f));
const tests = [...walk(path.join(root, "__tests__")), ...walk(path.join(root, "e2e"))].filter((f) => /\.(test|journey)\.tsx?$/.test(f));
const read = (f) => fs.readFileSync(f, "utf8");
const deepLinks = read(path.join(root, "lib/safeReturn.ts")) + (fs.existsSync(path.join(root, "lib/push/destination.ts")) ? read(path.join(root, "lib/push/destination.ts")) : "");
const has = (s, re) => re.test(s);
const rows = routes.map((f) => {
  const rel = path.relative(path.join(root, "app"), f).replace(/\.tsx$/, "");
  const url = "/" + rel.replace(/\(tabs\)\/?/, "").replace(/index$/, "").replace(/\[(\w+)\]/g, ":$1");
  const s = read(f);
  const importPath = rel;  // how tests import it: app/<rel>
  const testHits = tests.filter((t) => read(t).includes(`app/${importPath}"`) || read(t).includes(`app/${importPath}'`));
  const linkPath = url.replace(/:\w+/g, "").replace(/\/$/, "") || "/";
  const linked = srcFiles.filter((x) => x !== f && (read(x).includes(`"${linkPath}"`) || read(x).includes(`pathname: "${url.replace(/:(\w+)/g, "[$1]")}"`) || read(x).includes(`"${linkPath}/`) || read(x).includes(`\`${linkPath}/`))).length;
  return {
    route: url, file: path.relative(root, f), lines: s.split("\n").length,
    tab: rel.startsWith("(tabs)"), linkedFrom: linked,
    signedOut: has(s, /SignInPrompt|status === "signed-out"|signed-in"/), loading: has(s, /<Loading|Loading…|ActivityIndicator|isPending/),
    error: has(s, /ErrorState|isError|Try again/), empty: has(s, /EmptyState|Nothing|No \w+ yet|not available|not found/i),
    offline: has(s, /useOnline|offline|isPaused|OfflineBanner/i), redirect: has(s, /<Redirect/),
    deepLink: deepLinks.includes(linkPath.split("/")[1] ?? "~") ,
    testFiles: testHits.map((t) => path.relative(root, t)),
  };
});
if (process.argv.includes("--json")) console.log(JSON.stringify(rows, null, 2));
else {
  console.log("route | tab | linked | signed-out | loading | error | empty | offline | redirect | tests");
  for (const r of rows) console.log(`${r.route.padEnd(18)} ${r.tab ? "T" : "-"} ${String(r.linkedFrom).padStart(2)} ${["signedOut", "loading", "error", "empty", "offline", "redirect"].map((k) => (r[k] ? "y" : ".")).join(" ")} ${r.testFiles.length} ${r.testFiles.slice(0, 3).join(",")}`);
}

// node --test scripts/check-store-artwork.nodetest.mjs   (run from mobile/; named so Jest does not pick it up)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { EXPO_PLACEHOLDERS, OBSOLETE, REFERENCE_ONLY, STAGING_ONLY, artworkOf, colorsOf, pngInfo, problems } from "./check-store-artwork.mjs";

const hashOf = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const approvals = JSON.parse(readFileSync("assets/artwork-approvals.json", "utf8"));
const app = JSON.parse(readFileSync("app.json", "utf8")).expo;
const stagingConfig = {
  icon: "./assets/staging/icon.png",
  android: { adaptiveIcon: {
    backgroundColor: "#1F2328",
    foregroundImage: "./assets/staging/android-icon-foreground.png",
    backgroundImage: "./assets/staging/android-icon-background.png",
    monochromeImage: "./assets/staging/android-icon-monochrome.png" } },
  plugins: [["expo-splash-screen", { image: "./assets/staging/splash-icon.png", backgroundColor: "#1F2328" }]],
};
const approve = (entry) => ({ ...entry, status: "approved", approvedBy: "Paul", approvedOn: "2026-11-26" });

const infoOf = (p) => pngInfo(readFileSync(p));
const B = "../brand/approved/MatchSlot_Approved_Brand_Complete/";

test("live: the MatchSlot exports, pinned byte for byte, approved by Paul on 3 Dec 2026 (final visual acceptance)", () => {
  const art = artworkOf(app);
  assert.deepEqual(art.map(([l]) => l), ["icon", "android.adaptiveIcon.foregroundImage", "android.adaptiveIcon.backgroundImage", "expo-splash-screen.image", "expo-splash-screen.android.image", "expo-notifications.icon"]);
  assert.deepEqual(problems("live", art, colorsOf(app), hashOf, approvals, infoOf), []);
  assert.equal(approvals.live.status, "approved");
  assert.equal(approvals.live.approvedBy, "Paul");
  assert.equal(approvals.live.approvedOn, "2026-12-03");
  // the device checks are retained, not waived, by the approval
  assert.match(approvals.live.approvalNote, /parallax\/clipping/);
  assert.match(approvals.live.approvalNote, /physical-device acceptance/);
});

test("the approval covers exactly these files: any other icon or splash file fails even now", () => {
  const art = artworkOf(app);
  const otherHash = (p) => (p.endsWith("android-icon-foreground.png") ? "f".repeat(64) : hashOf(p));
  assert.ok(problems("live", art, colorsOf(app), otherHash, approvals, infoOf).some((x) => x.includes("android-icon-foreground.png")));
});

test("once Paul accepts (status, approver, date), exactly these files and colours pass", () => {
  const ok = { ...approvals, live: approve(approvals.live) };
  assert.deepEqual(problems("live", artworkOf(app), colorsOf(app), hashOf, ok, infoOf), []);
});

test("the app icon is the approved iOS icon byte for byte; no placeholder name or file is left in the live config", () => {
  assert.equal(hashOf("assets/icon.png"), hashOf(B + "02_iOS/MatchSlot_iOS.png"));
  assert.ok(!JSON.stringify(app).includes("splash-icon.png"));
  assert.ok(!JSON.stringify(app).includes("android-icon-background.png"));
  assert.ok(!JSON.stringify(app).includes("android-icon-monochrome.png"));
});

test("live artwork that merely differs from the placeholder is NOT approved (decision 25 Nov)", () => {
  const pending = { ...approvals, live: { ...approvals.live, status: "pending_acceptance", approvedBy: null, approvedOn: null } };
  const p = problems("live", [["icon", "./assets/final.png"]], {}, () => "0".repeat(64), pending);
  assert.ok(p.includes("icon (./assets/final.png) is not in the approved artwork list"));
  assert.ok(p.includes("the live artwork is not approved (status: pending_acceptance)"));
  // and with the live entry approved, an unlisted file is still refused
  assert.ok(problems("live", [["icon", "./assets/final.png"]], {}, () => "0".repeat(64), approvals).includes("icon (./assets/final.png) is not in the approved artwork list"));
});

test("superseded artwork, the STG files in live, and brand reference sheets are refused even if listed as approved", () => {
  const [old] = OBSOLETE.keys();
  const [stg] = STAGING_ONLY;
  const [ref] = REFERENCE_ONLY.keys();
  const listed = (h) => ({ live: approve({ files: { "./assets/x.png": h }, colors: {} }), staging: approve({ files: { "./assets/staging/x.png": h }, colors: {} }) });
  assert.ok(problems("live", [["icon", "./assets/x.png"]], {}, () => old, listed(old)).some((x) => x.includes("superseded artwork")));
  assert.ok(problems("staging", [["icon", "./assets/staging/x.png"]], {}, () => old, listed(old)).some((x) => x.includes("superseded artwork")));
  assert.ok(problems("live", [["icon", "./assets/x.png"]], {}, () => stg, listed(stg)).some((x) => x.includes("staging STG artwork")));
  assert.deepEqual(problems("staging", [["icon", "./assets/staging/x.png"]], {}, () => stg, listed(stg)), []);   // fine in staging
  assert.ok(problems("live", [["icon", "./assets/x.png"]], {}, () => ref, listed(ref)).some((x) => x.includes("not a platform asset")));
  // the reference hashes really are the package's reference files
  for (const [h, what] of REFERENCE_ONLY) assert.equal(hashOf(B + what.split(", ").pop()), h, what);
});

test("platform rules: a transparent or small app icon, a non-square adaptive foreground or Android splash are refused", () => {
  const ok = (h) => ({ live: approve({ files: { "./assets/x.png": h }, colors: {} }) });
  const P = (label, info) => problems("live", [[label, "./assets/x.png"]], {}, () => "a".repeat(64), ok("a".repeat(64)), () => info);
  assert.ok(P("icon", { width: 1024, height: 1024, alpha: true }).some((x) => x.includes("alpha channel")));
  assert.ok(P("icon", { width: 512, height: 512, alpha: false }).some((x) => x.includes("at least 1024")));
  assert.ok(P("android.adaptiveIcon.foregroundImage", { width: 1024, height: 900, alpha: true }).some((x) => x.includes("adaptive foreground")));
  assert.ok(P("expo-splash-screen.android.image", { width: 955, height: 939, alpha: false }).some((x) => x.includes("must be square")));
  assert.ok(P("icon", null).some((x) => x.includes("not a PNG")));
  assert.deepEqual(P("icon", { width: 1024, height: 1024, alpha: false }), []);
  // and the real files obey them
  assert.deepEqual(infoOf("assets/icon.png"), { width: 1024, height: 1024, alpha: false });
  assert.equal(infoOf("assets/android-icon-foreground.png").alpha, true);
});

test("every splash override is checked: an Android or iOS image that bypassed the list would fail", () => {
  const cfg = { icon: "./assets/icon.png", plugins: [["expo-splash-screen", { image: "a.png", android: { image: "b.png", dark: { image: "c.png" }, xxhdpi: "d.png" }, ios: { image: "e.png", tabletImage: "f.png" }, dark: { image: "g.png" } }]] };
  const paths = artworkOf(cfg).map(([, p]) => p);
  for (const f of ["a", "b", "c", "d", "e", "f", "g"]) assert.ok(paths.includes(`./${f}.png`), f);
  assert.deepEqual(colorsOf({ plugins: [["expo-splash-screen", { backgroundColor: "#000000", android: { backgroundColor: "#111111" } }]] }),
    { splashBackground: "#000000", "splashBackground.android": "#111111" });
});

test("the STG staging artwork, approved by Paul on 25 Nov 2026, passes exactly as pinned", () => {
  const art = artworkOf(stagingConfig);
  assert.equal(art.length, 5);
  assert.equal(approvals.staging.status, "approved");
  assert.equal(approvals.staging.approvedBy, "Paul");
  assert.equal(approvals.staging.approvedOn, "2026-11-25");
  assert.deepEqual(problems("staging", art, colorsOf(stagingConfig), hashOf, approvals), []);
});

test("without the recorded approval the same artwork is refused", () => {
  const pending = { ...approvals, staging: { ...approvals.staging, status: "pending_review", approvedBy: null, approvedOn: null } };
  assert.deepEqual(problems("staging", artworkOf(stagingConfig), colorsOf(stagingConfig), hashOf, pending),
    ["the staging artwork is not approved (status: pending_review)"]);
});

test("a different image under assets/staging/ fails even when approved: the folder proves nothing about the design", () => {
  const ok = { ...approvals, staging: approve(approvals.staging) };
  const tampered = (p) => (p === "./assets/staging/icon.png" ? "f".repeat(64) : hashOf(p));
  const p = problems("staging", artworkOf(stagingConfig), colorsOf(stagingConfig), tampered, ok);
  assert.equal(p.length, 1);
  assert.match(p[0], /^icon \(\.\/assets\/staging\/icon\.png\) differs from the approved artwork/);
});

test("a changed background colour fails", () => {
  const ok = { ...approvals, staging: approve(approvals.staging) };
  const p = problems("staging", artworkOf(stagingConfig), { ...colorsOf(stagingConfig), splashBackground: "#FFC400" }, hashOf, ok);
  assert.deepEqual(p, ["colour splashBackground #FFC400 is not the approved #1F2328"]);
});

test("staging that falls back to a live file fails, and so does an approval without approver or date", () => {
  const p = problems("staging", [["splash", "./assets/other.png"]], {}, () => "x", approvals);
  assert.ok(p.includes("splash (./assets/other.png) is not staging artwork (expected assets/staging/…)"));
  for (const half of [{ approvedBy: null }, { approvedOn: "tomorrow" }]) {
    const a = { ...approvals, staging: { ...approve(approvals.staging), ...half } };
    assert.ok(problems("staging", artworkOf(stagingConfig), colorsOf(stagingConfig), hashOf, a).some((x) => x.startsWith("the staging artwork is not approved")));
  }
});

test("a config with no icon fails", () => {
  assert.ok(problems("live", artworkOf({ plugins: ["expo-router"] }), {}, hashOf, approvals).includes("the config names no icon at all"));
});

test("no file left under assets/ is a placeholder or superseded artwork; STG files only under assets/staging/", () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.png$/.test(e.name) ? [`${d}/${e.name}`] : []));
  for (const f of walk("assets")) {
    const h = hashOf(f);
    assert.ok(!EXPO_PLACEHOLDERS.has(h), `${f} is an Expo template file`);
    assert.ok(!OBSOLETE.has(h), `${f} is superseded artwork`);
    if (STAGING_ONLY.has(h)) assert.ok(f.startsWith("assets/staging/"), `${f} is STG artwork outside assets/staging/`);
  }
});

test("the notification icon is gated like every other artwork file", () => {
  const cfg = { icon: "./assets/icon.png", plugins: [["expo-notifications", { icon: "./assets/notification-icon.png", defaultChannel: "games" }]] };
  assert.deepEqual(artworkOf(cfg).map(([l]) => l), ["icon", "expo-notifications.icon"]);
  assert.deepEqual(artworkOf({ icon: "./assets/icon.png", plugins: [["expo-notifications", { defaultChannel: "games" }]] }).map(([l]) => l), ["icon"]);
});

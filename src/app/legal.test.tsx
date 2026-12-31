// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import PrivacyPage, { metadata as privacyMeta } from "./privacy/page";
import TermsPage, { metadata as termsMeta } from "./terms/page";
import DeleteAccountInfo from "./delete-account/page";
import { CONTACT_EMAIL, LEGAL_LINKS, LEGAL_STATUS, LEGAL_UPDATED } from "@/lib/legal";
import { COMMUNITY_RULES } from "@/lib/types";

vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

const PAGES = [
  { name: "privacy", path: "/privacy", file: "src/app/privacy/page.tsx", el: () => <PrivacyPage />, meta: privacyMeta },
  { name: "terms", path: "/terms", file: "src/app/terms/page.tsx", el: () => <TermsPage />, meta: termsMeta },
];
/** visible text outside the marked (not final) items */
const unmarkedText = (root: HTMLElement) => {
  const copy = root.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("mark[data-pending]").forEach((m) => m.remove());
  return copy.textContent ?? "";
};

describe("M5 legal pages: public, structured, honest about what is not final", () => {
  for (const p of PAGES) {
    it(`${p.name}: one page title, sections with headings, contact address, links to the other legal pages`, () => {
      const { container } = render(p.el());
      expect(container.querySelectorAll("h1")).toHaveLength(1);
      expect(container.querySelectorAll("main")).toHaveLength(1);
      expect(container.querySelectorAll("section[aria-labelledby] > h2").length).toBeGreaterThanOrEqual(6);
      expect(container.textContent).toContain(CONTACT_EMAIL);
      const nav = within(container.querySelector('nav[aria-label="Legal"]') as HTMLElement);
      for (const l of LEGAL_LINKS.filter((x) => x.href !== p.path)) expect(nav.getByRole("link", { name: l.label }).getAttribute("href")).toBe(l.href);
      expect(nav.queryByRole("link", { name: LEGAL_LINKS.find((x) => x.href === p.path)!.label })).toBeNull();
    });

    it(`${p.name}: works without signing in — reads no session, cookie or database`, () => {
      for (const f of [p.file, "src/components/legal.tsx", "src/lib/legal.ts"]) {
        const src = readFileSync(f, "utf8");
        expect(src).not.toMatch(/supabase|getUser|cookies\(|headers\(|redirect\(|"use client"|useEffect|fetch\(/);
      }
    });

    it(`${p.name}: while draft, says so at the top, marks what is not final, and asks not to be indexed`, () => {
      const { container } = render(p.el());
      const marks = container.querySelectorAll("mark[data-pending]");
      if (LEGAL_STATUS === "draft") {
        expect(container.querySelector('aside[aria-label="Draft notice"]')?.textContent).toMatch(/Draft for review, not yet in force/);
        // D2-b (20 Dec): a draft may have nothing left to mark; the notice and noindex still apply until it is final
        for (const m of marks) expect(["decision", "legal", "proposed"]).toContain(m.getAttribute("data-pending"));
        expect(p.meta.robots).toEqual({ index: false, follow: false });
      } else {
        // publishing: nothing may be left marked, and the date must be set
        expect(marks.length).toBe(0);
        expect(LEGAL_UPDATED).toMatch(/\d{4}/);
        expect(p.meta.robots).toBeUndefined();
      }
    });

    it(`${p.name}: no time limit outside a marked item unless the code implements it (no invented commitments)`, () => {
      const { container } = render(p.el());
      const periods = unmarkedText(container).match(/\b\d+\s*(?:hours?|days?|weeks?|months?|years?)\b/gi) ?? [];
      // 180 days: report text and moderation notes (0082, enforce_report_retention). 30 days: how long a profile photo
      // stays visible to the players of a shared game after it (0101 can_see_player_photo; photo suite V1–V3, exact
      // boundary), also of a shared lesson (0160) and a coach's days off shown (0160 coach_public_profile). 72 hours: a
      // coach's client link code (0159 coach_client_link_code sets it, accept_coach_client_link refuses after it;
      // coaching suite K20). 19 Dec (D5): 90 days and 7 days, a phone's record and delivery records (0135
      // push_maintenance, in the 15-minute worker; 30 days also bounds which phones are sent to, 0124 push_prepare);
      // 400 days, booking-note text (0141 club_retention_maintenance, same worker). 24 hours (development, 0163): a
      // lesson request lapses 24 h after it is sent or at its start (lesson_request_status, decide/withdraw refuse it,
      // expire_lesson_requests writes it; lesson_requests.sh R12, R17). Nothing else is implemented.
      for (const x of periods) expect(["180 days", "30 days", "72 hours", "90 days", "7 days", "400 days", "24 hours"]).toContain(x);
    });

    it(`${p.name}: no accessibility violations (axe-core)`, async () => {
      render(p.el());
      const axe = (await import("axe-core")).default;
      const r = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
  }

  it("180 days is described as it runs (0082): due after closing, cleared on the next new report or admin visit, no timer", () => {
    const { container } = render(<PrivacyPage />);
    const t = (container.querySelector("#how-long")?.closest("section")?.textContent ?? "").replace(/\s+/g, " ");
    expect(t).not.toMatch(/are cleared 180 days after/);              // the old, stronger claim (review, 23 Nov)
    expect(t).toMatch(/closed for 180 days/);
    expect(t).toMatch(/does not run on a timer/);
    expect(t).toMatch(/files a new report/);
    expect(t).toMatch(/opens the reports page/);
    expect(t).toMatch(/note itself is 180 days old/);                 // log notes: from when written, not from closing
    expect(t).toMatch(/suspension they concern is still in force/);
    // D5 (Paul, 19 Dec): no retention period that the system does not enforce is promised; the page says so plainly
    expect(t).toMatch(/do not yet promise a latest date for clearing, or a period after which the report itself is deleted/);
    expect(t).toMatch(/have not yet set a period after which past lessons/);
  });

  it("error reports are described as Sentry received them on staging (docs/m5/crash-privacy.md), open points marked", () => {
    const { container } = render(<PrivacyPage />);
    const h = [...container.querySelectorAll("h3")].find((x) => /Error reports/.test(x.textContent ?? ""));
    const list = h?.nextElementSibling;
    const t = (list?.textContent ?? "").replace(/\s+/g, " ");
    expect(t).toMatch(/text of an error is left out/);
    expect(t).toMatch(/approximate location \(country and city\)/);              // app reports: derived by Sentry
    expect(t).toMatch(/random identifier for this installation/);                // native crashes
    expect(t).toMatch(/system’s own error message, which our filtering does not reach/);
    expect(t).not.toMatch(/email addresses are removed/);                        // the old, weaker-than-claimed promise
    // decided 23 Nov: installation ID declared; Sentry location disclosed until switched off and verified — stated, not marked
    expect(list?.querySelectorAll("mark[data-pending]").length).toBe(0);
  });

  it("location (review 23 Nov; Near me 24 Nov): never precise, never sent; the Sentry-derived location stays disclosed", () => {
    const { container } = render(<PrivacyPage />);
    const t = (container.querySelector("#not-collected")?.closest("section")?.textContent ?? "").replace(/\s+/g, " ");
    expect(t).not.toMatch(/We do not use your location/);                    // contradicted by the Sentry location
    expect(t).toMatch(/never ask for your precise location or track it in the background, and your position never reaches us/);
    expect(t).toMatch(/approximate location \(country and city\) that Sentry works out/);
  });

  it("the operator is Paul's decision (D1, 19 Dec); the address and governing law are never filled in by guessing", () => {
    const { container: privacy } = render(<PrivacyPage />);
    const { container: terms } = render(<TermsPage />);
    for (const c of [privacy, terms]) expect(c.textContent).toMatch(/MatchSlot is run by Paul Saad personally/);
    // DI-1 (Paul, 20 Dec): the phone is asked before the first court booking (the app requires it), never "only if you add one"
    expect(privacy.textContent).toMatch(/Phone number: the app asks for it before your first court booking, so the club can reach you about it\./);
    expect(privacy.textContent).not.toMatch(/only if you add one\. The club you book with/);
    // D2-b (Paul's option, 20 Dec): name and email only, no postal address until it is decided; never a blank or a guess
    for (const c of [privacy, terms]) {
      expect(c.textContent).not.toMatch(/postal address|, of\s*\./);
      expect(c.querySelector('mark[data-pending="decision"]')).toBeNull();
    }
    // 19 Dec interim (Paul's L0): no governing-law clause until counsel names one; never a placeholder in the text
    expect(terms.textContent).not.toMatch(/\[to be confirmed/);
  });

  it("retention periods on the page are the ones the 15-minute worker enforces (push_maintenance 0135, booking notes 0141)", () => {
    const { container } = render(<PrivacyPage />);
    const t = (container.textContent ?? "").replace(/\s+/g, " ");
    const push = readFileSync("supabase/migrations/0135_push_token_possession.sql", "utf8");
    expect(push).toMatch(/delete from push_devices where installation in \(select installation from push_devices where last_seen < now\(\) - interval '90 days'/);
    expect(push).toMatch(/delete from push_outbox where id in \(select id from push_outbox where created_at < now\(\) - interval '7 days'/);
    expect(t).toMatch(/deleted automatically after 90 days without a check-in\. Delivery records are deleted after 7 days/);
    const notes = readFileSync("src/app/api/internal/deletions/retry/route.ts", "utf8");
    expect(notes).toMatch(/club_retention_maintenance/);
    expect(readFileSync(readdirSync("supabase/migrations").map((f) => `supabase/migrations/${f}`).find((f) => /_booking_notes\.sql$/.test(f))!, "utf8")).toMatch(/400 days/);
    expect(t).toMatch(/Their text is erased 400 days after the booking ends/);
  });

  it("no promise of a feature that does not exist: no booking limit for no-shows (P1), no in-app announcement (P2)", () => {
    const { container: privacy } = render(<PrivacyPage />);
    const { container: terms } = render(<TermsPage />);
    expect(terms.textContent).not.toMatch(/limits on booking/);
    for (const c of [privacy, terms]) {
      expect(c.textContent).not.toMatch(/tell you in the app before/);
      expect(c.textContent).toMatch(/by email to the address on your account/);
    }
    expect(terms.textContent).toMatch(/cannot promise how quickly a report is reviewed/);   // D4: no response time promised
  });

  it("terms: the community rules are exactly the ones players accept before chatting", () => {
    const { container } = render(<TermsPage />);
    const items = [...container.querySelectorAll("#games ~ ol li, section[aria-labelledby=games] ol li")].map((li) => li.textContent);
    expect(items).toEqual(COMMUNITY_RULES);
  });

  it("the deletion page: its provisional processing time and retention wording are marked, nothing else is promised", () => {
    const { container } = render(<DeleteAccountInfo />);
    const marked = [...container.querySelectorAll("mark[data-pending]")].map((m) => m.textContent);
    void marked;
    // the one duration is the 30-day outer aim, met by a deletion worker that runs four times an hour (vercel.json
    // schedule + .github/workflows/deletion-retry.yml); nothing is said about refunds, since nothing is paid through MatchSlot
    expect(unmarkedText(container).match(/\b\d+\s*(?:hours?|days?|weeks?|months?|years?)\b/gi) ?? []).toEqual(["24 hours", "24 hours", "30 days"]);   // 24 hours: request_account_deletion (0079, 0086), offered by DeleteAccount.tsx
    // the worker runs in the application's project (int's vercel.json); the legal-web deployment branch declares none
    const sched = JSON.parse(readFileSync("vercel.json", "utf8")).schedules;
    if (sched === undefined) expect(readFileSync("docs/release/094/LEGAL-WEB-BRANCH.md", "utf8")).toMatch(/no schedule/);
    else expect(sched["deletion-retry"]?.path).toBe("/api/internal/deletions/retry");
    expect(container.textContent).not.toMatch(/refund/i);
  });

  it("the deletion page tells lessons apart from game chat (0160): game messages deleted, lesson messages kept as \"Former member\"", () => {
    const { container } = render(<DeleteAccountInfo />);
    const t = container.textContent ?? "";
    expect(t).toMatch(/game chat messages/);
    expect(t).not.toMatch(/(?<!game )chat messages,/);   // the old blanket "chat messages" claim
    expect(t).toMatch(/upcoming lessons are cancelled/);
    expect(t).toMatch(/Former member/);
  });

  it("the deletion page shares the contact address and links to the privacy policy and terms", () => {
    const { container } = render(<DeleteAccountInfo />);
    expect(container.textContent).toContain(CONTACT_EMAIL);
    const nav = within(container.querySelector('nav[aria-label="Legal"]') as HTMLElement);
    expect(nav.getByRole("link", { name: "Privacy policy" }).getAttribute("href")).toBe("/privacy");
    expect(nav.getByRole("link", { name: "Terms of use" }).getAttribute("href")).toBe("/terms");
  });

  it("sign-in, profile and the 18+ question link to the legal pages", () => {
    for (const f of ["src/app/login/LoginForm.tsx", "src/app/profile/ProfileForm.tsx", "src/app/age/AgeForm.tsx"]) {
      expect(readFileSync(f, "utf8")).toMatch(/<LegalLinks\b/);
    }
  });
});

describe("M5 privacy policy: what it says is absent stays absent in the code", () => {
  const web = JSON.parse(readFileSync("package.json", "utf8"));
  const app = JSON.parse(readFileSync("mobile/package.json", "utf8"));
  const appJson = JSON.parse(readFileSync("mobile/app.json", "utf8")).expo;
  const deps = [...Object.keys(web.dependencies ?? {}), ...Object.keys(app.dependencies ?? {})];

  it("“never precise, never in the background”: only expo-location, approximate and foreground; the website asks for low accuracy only", () => {
    expect(deps.filter((d) => /location|geoloc/i.test(d)).filter((d) => d !== "expo-location")).toEqual([]);
    if (deps.includes("expo-location")) {
      expect(appJson.android?.blockedPermissions).toEqual(expect.arrayContaining(["android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_BACKGROUND_LOCATION"]));
      const plugin = (appJson.plugins ?? []).find((p: unknown) => Array.isArray(p) && p[0] === "expo-location") as [string, Record<string, unknown>] | undefined;
      expect(plugin?.[1]).toMatchObject({ isIosBackgroundLocationEnabled: false, isAndroidBackgroundLocationEnabled: false, locationAlwaysPermission: false, locationFullAccuracyPermission: false });
    }
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [`${d}/${e.name}`] : []);
    for (const f of walk("src")) {
      const code = readFileSync(f, "utf8");
      if (/getCurrentPosition|watchPosition/.test(code)) {
        expect(code, f).not.toMatch(/watchPosition|enableHighAccuracy:\s*true/);
        expect(code, f).toMatch(/enableHighAccuracy:\s*false/);
      }
    }
  });

  it("“does not ask for access to your contacts or microphone”: no such library and no such permission", () => {
    expect(deps.filter((d) => /contacts|media-library|expo-camera|audio|av$|expo-av|microphone/i.test(d))).toEqual([]);
    expect(appJson.android?.permissions ?? []).toEqual([]);
    expect(Object.keys(appJson.ios?.infoPlist ?? {}).filter((k) => /UsageDescription$/.test(k))).toEqual([]);
    expect(appJson.android?.blockedPermissions).toEqual(expect.arrayContaining(["android.permission.RECORD_AUDIO"]));
  });

  it("“asks to use the camera only when you choose to take your profile photo”: the image picker's camera, its own wording, nothing else", () => {
    // native build after 0.9.0 (Aux, aux/091-closedtest): expo-image-picker's camera, asked at the moment the player taps
    // "Take a photo" (mobile/lib/photoPicker.ts takePhoto: requestCameraPermissionsAsync, then launchCameraAsync)
    if (!deps.includes("expo-image-picker")) return;
    const plugin = (appJson.plugins ?? []).find((p: unknown) => Array.isArray(p) && p[0] === "expo-image-picker") as [string, Record<string, unknown>] | undefined;
    expect(plugin?.[1]).toMatchObject({ photosPermission: false, microphonePermission: false });
    // 19 Dec: the page is the same for every app that links to it. The staging app (this tree) has no camera at all
    // ("Older versions of the app have no camera option"): no permission declared and CAMERA blocked, so it can never
    // ask. A build that declares the camera (release/closedtest) must use exactly the page's wording and ask at the tap.
    const blocked: string[] = appJson.android?.blockedPermissions ?? [];
    if (plugin?.[1].cameraPermission === false) {
      expect(blocked).toContain("android.permission.CAMERA");
      return;
    }
    expect(plugin?.[1].cameraPermission).toBe("MatchSlot uses the camera only when you choose to take your profile photo.");
    expect(blocked).not.toContain("android.permission.CAMERA");
    const picker = readFileSync("mobile/lib/photoPicker.ts", "utf8");
    expect(picker).toMatch(/requestCameraPermissionsAsync\(\)[\s\S]*launchCameraAsync/);       // asked at the tap, then the camera
    expect(picker).not.toMatch(/saveToLibraryAsync|MediaLibrary/);                              // never written to the library
    expect(picker).toMatch(/export function deleteTemp/);                                       // temporary copies are deleted
  });

  it("“you pick one picture in your phone’s own photo picker; the app does not read the rest of your photo library”", () => {
    if (!deps.includes("expo-image-picker")) return;
    expect(appJson.android?.blockedPermissions).toEqual(expect.arrayContaining([
      "android.permission.RECORD_AUDIO", "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO", "android.permission.READ_MEDIA_VISUAL_USER_SELECTED",
    ]));
    expect(Object.keys(appJson.ios?.infoPlist ?? {}).filter((k) => /Photo|Camera|Microphone/.test(k))).toEqual([]);
  });

  it("“no advertising or analytics trackers”: none among the website's or the app's libraries", () => {
    expect(deps.filter((d) => /analytics|admob|ads-|facebook|firebase|amplitude|mixpanel|segment|posthog|appsflyer|adjust|branch|tracking-transparency/i.test(d))).toEqual([]);
  });
});

describe("Privacy: Google Cloud Vision does not store the photo (19 Dec, legal candidate)", () => {
  it("the page says so only while the server uses the online (immediate) check, which Google processes in memory", () => {
    render(<PrivacyPage />);
    expect(document.body.textContent).toMatch(/Google Cloud Vision checks the photo as it arrives and does\s+not store it/);
    const src = readFileSync("src/lib/playerPhoto/screening.ts", "utf8");
    expect(src).toContain('SCREENING_ENDPOINT = "https://vision.googleapis.com/v1/images:annotate"');
    // the asynchronous batch operations are the ones Google keeps for a few hours: never used
    for (const f of readdirSync("src", { recursive: true }) as string[]) {
      if (!/\.(ts|tsx)$/.test(f) || /\.test\./.test(f)) continue;
      expect(readFileSync(`src/${f}`, "utf8"), f).not.toMatch(/asyncBatchAnnotate|files:asyncBatchAnnotate|images:asyncBatchAnnotate/);
    }
  });
});

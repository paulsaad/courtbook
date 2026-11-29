// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
        expect(container.querySelector('aside[aria-label="Draft notice"]')?.textContent).toMatch(/Draft for review — not yet in force/);
        expect(marks.length).toBeGreaterThan(0);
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
      // 180 days: report text and moderation notes (0082, enforce_report_retention), and report photo copies (0101).
      // 30 days: photo visibility after a game, and photo copies after a legal hold is released (0101).
      for (const x of periods) expect(["180 days", "30 days"]).toContain(x);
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
    expect(container.querySelector("#how-long")?.closest("section")?.querySelector('mark[data-pending="decision"]')?.textContent).toMatch(/No latest date[\s\S]*retention policy is approved/);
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

  it("the operator, address and governing law are never filled in by guessing: they stay marked", () => {
    const { container: privacy } = render(<PrivacyPage />);
    const { container: terms } = render(<TermsPage />);
    if (LEGAL_STATUS === "draft") {
      expect(privacy.querySelector('mark[data-pending="decision"]')?.textContent).toMatch(/operator/);
      expect(terms.textContent).toMatch(/\[jurisdiction\]/);
    }
  });

  it("terms: the community rules are exactly the ones players accept before chatting", () => {
    const { container } = render(<TermsPage />);
    const items = [...container.querySelectorAll("#games ~ ol li, section[aria-labelledby=games] ol li")].map((li) => li.textContent);
    expect(items).toEqual(COMMUNITY_RULES);
  });

  it("the deletion page: its provisional processing time and retention wording are marked, nothing else is promised", () => {
    const { container } = render(<DeleteAccountInfo />);
    const marked = [...container.querySelectorAll("mark[data-pending]")].map((m) => m.textContent);
    if (LEGAL_STATUS === "draft") {
      expect(marked.some((t) => /within 30 days/.test(t ?? ""))).toBe(true);
      expect(marked.some((t) => /the period the law requires/.test(t ?? ""))).toBe(true);
    }
    expect(unmarkedText(container).match(/\b\d+\s*(?:hours?|days?|weeks?|months?|years?)\b/gi) ?? []).toEqual([]);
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

describe("profile photos (0101): what the privacy policy says is what the database does", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/0101_player_photos.sql"), "utf8");
  const route = readFileSync(join(process.cwd(), "src/app/api/player-photo/route.ts"), "utf8");
  const text = () => render(<PrivacyPage />).container.textContent ?? "";
  it("30 days after a shared game ended, organiser and accepted players only, never across a block", () => {
    expect(sql).toMatch(/coalesce\(m\.end_at, m\.start_at\) > now\(\) - interval '30 days'/);
    expect(text()).toMatch(/organiser and accepted players of a game you share with\s+them, from when you are both in it until 30 days after it ended/);
    expect(text()).toMatch(/to someone you blocked or who blocked you/);
  });
  it("at most 256 × 256 and 10 upload tries an hour, as enforced", () => {
    expect(sql).toMatch(/width between 32 and 256/);
    expect(sql).toMatch(/interval '1 hour'/);
    expect(route).toMatch(/10 attempts an hour/);
    expect(text()).toMatch(/at most 256 × 256 pixels/);
    expect(text()).toMatch(/at most 10 tries an hour/);
  });
  it("the report copy: 180 days after closing, kept under a legal hold and 30 days after its release; its legal basis stays marked", () => {
    expect(sql).toMatch(/legal_hold_released_at < now\(\) - interval '30 days'/);
    expect(text()).toMatch(/released it is kept for 30 more days/);
    const { container } = render(<PrivacyPage />);
    const legal = [...container.querySelectorAll('mark[data-pending="legal"]')].map((m) => m.textContent ?? "");
    expect(legal.some((t) => /legal basis for keeping the copy/.test(t))).toBe(true);
    expect(legal.some((t) => /database backups/.test(t))).toBe(true);
  });
  it("passwords: none is needed, and the policy does not claim no player can have one", () => {
    expect(text()).toMatch(/You never need a password/);
    expect(text()).toMatch(/If an account has one, such as the\s+account app-store reviewers use/);
    expect(text()).not.toMatch(/Players never set a password|only accounts with a password|We never receive a password from you/);
  });
  it("profile photos: the sharing sentence defers to Who can see what (review 29 Nov)", () => {
    expect(text()).toMatch(/shown only to the people described under “Who can see what”, and we do not share them with\s+anyone else/);
    expect(text()).not.toMatch(/training\s+models, and we do not share them with anyone else/);
    expect(text()).toMatch(/organiser and accepted players of a game you share/);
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

  it("“The app does not ask for … contacts, photos, camera or microphone”: no such library and no such permission", () => {
    expect(deps.filter((d) => /contacts|image-picker|media-library|camera|audio|av$|expo-av|microphone/i.test(d))).toEqual([]);
    expect(appJson.android?.permissions ?? []).toEqual([]);
    expect(Object.keys(appJson.ios?.infoPlist ?? {}).filter((k) => /UsageDescription$/.test(k))).toEqual([]);
  });

  it("“no advertising or analytics trackers”: none among the website's or the app's libraries", () => {
    expect(deps.filter((d) => /analytics|admob|ads-|facebook|firebase|amplitude|mixpanel|segment|posthog|appsflyer|adjust|branch|tracking-transparency/i.test(d))).toEqual([]);
  });
});

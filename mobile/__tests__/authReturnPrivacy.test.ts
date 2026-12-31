/**
 * Paul, 20 Dec: the Google return address and its one-time code never reach application logs, crash diagnostics or error
 * reports. Every channel a crash event can carry is fed the return address with a code; none of it survives scrubEvent /
 * scrubBreadcrumb (the only path from the JavaScript side to Sentry: beforeSend and beforeBreadcrumb). The app source
 * has no console output, and the two sign-in diagnostics are fixed texts.
 */
jest.mock("@sentry/react-native", () => ({ init: jest.fn(), wrap: (c: unknown) => c, captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock("expo-updates", () => ({ updateId: null, channel: "closedtest" }));
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { scrubBreadcrumb, scrubEvent } from "../lib/crash";

const CODE = "Zq7pLx9AbCdEf0123456789";
const URLS = [`matchslot://auth-callback?code=${CODE}`, `matchslot:///auth-callback?code=${CODE}`, `matchslot://auth-callback#code=${CODE}`,
  `matchslot-staging://auth-callback?code=${CODE}&state=x`, `https://pwznauyioqykdwodwpvx.supabase.co/auth/v1/callback?code=${CODE}`,
  `https://pwznauyioqykdwodwpvx.supabase.co/auth/v1/token?grant_type=pkce&auth_code=${CODE}`];

it.each(URLS)("no trace of the code or the return query in a scrubbed event: %s", (url) => {
  const event = {
    event_id: "e1", message: `Unmatched route ${url}`, platform: "javascript", level: "error", transaction: url,
    request: { url, method: "GET", query_string: `code=${CODE}`, headers: { Referer: url } },
    exception: { values: [{ type: "Error", value: `Cannot open ${url}`, stacktrace: { frames: [{ filename: url, function: `open ${url}`, abs_path: url }] } }] },
    breadcrumbs: [
      { category: "navigation", data: { from: "/sign-in", to: url } },
      { category: "fetch", type: "http", data: { method: "POST", url, status_code: 400, body: `auth_code=${CODE}` } },
      { category: "console", message: url }, { category: "ui.click", message: url }, { message: url },
    ],
    extra: { url }, tags: { url, update_id: "built-in" }, contexts: { app: { deep_link: url }, os: { name: "Android", version: url } },
    user: { id: CODE }, fingerprint: [url],
  };
  const out = JSON.stringify(scrubEvent(event as never));
  expect(out).not.toContain(CODE);
  expect(out).not.toMatch(/code=|auth_code|[?#]/);
  for (const b of event.breadcrumbs) expect(JSON.stringify(scrubBreadcrumb(b as never))).not.toContain(CODE);
});

it("the two Google sign-in diagnostics are fixed texts, sent without the returned address", () => {
  const src = readFileSync(join(__dirname, "../app/sign-in.tsx"), "utf8");
  expect(src.match(/diagnose\([^)]*\)/g)).toEqual(['diagnose("google_return_wrong_place")', 'diagnose("google_return_no_code")']);
  expect(src).not.toMatch(/captureMessage|captureException|addBreadcrumb|console\./);
  const crash = readFileSync(join(__dirname, "../lib/crash.ts"), "utf8");
  expect(crash).toMatch(/google_return_no_code: "Google sign-in: return without a code"/);
  expect(crash).toMatch(/google_return_wrong_place: "Google sign-in: return to another address"/);
});

it("no console output anywhere in the app's own source (app/, lib/, components/), except the emulator-only report dump", () => {
  const hits: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) {
    readFileSync(p, "utf8").split("\n").forEach((l) => { if (/\bconsole\.(log|warn|error|info|debug|trace)\(/.test(l)) hits.push(`${p}: ${l.trim().slice(0, 60)}`); }); } } };
  for (const d of ["app", "lib", "components"]) walk(join(__dirname, "..", d));
  // the only one: the emulator-only report dump (EXPO_PUBLIC_E2E builds), matched by its text, not its line number
  expect(hits.map((h) => h.replace(/^.*mobile\//, ""))).toEqual([expect.stringMatching(/^lib\/crash\.ts: .*console\.log\(`SENTRY_EVENT /)]);
});

it("the Supabase client never reads a session from a URL", () => {
  expect(readFileSync(join(__dirname, "../lib/supabase.ts"), "utf8")).toMatch(/detectSessionInUrl: false/);
});

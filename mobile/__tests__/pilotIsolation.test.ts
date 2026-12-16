/**
 * Round 2, WS11 (16 Dec): a misconfigured build fails safe. Exhaustive: every app identity this project has ever
 * shipped (plus look-alikes and none) × every database address shape, through the REAL lib/supabase module (env and
 * application id injected per case). The rule, stated independently of the code: a native app connects only to its own
 * project; anything else connects to nothing (the client is built on https://connection-blocked.invalid, which can
 * never resolve) and the app shows why. Without an application id (web screenshots, tests) the address is used as given.
 */
const STAGING = "https://pwznauyioqykdwodwpvx.supabase.co", LIVE = "https://lgujfbwunokobjxlvpuf.supabase.co";
const APPS: [string | null, "staging" | "production" | null | "refuse"][] = [
  ["app.matchslot.mobile.staging", "staging"], ["app.courtbook.mobile.staging", "staging"],
  ["app.matchslot.mobile", "production"], ["app.courtbook.mobile", "production"],
  ["app.matchslot.mobile.staging.debug", "refuse"], ["app.matchslot.mobilex", "refuse"], ["com.example.app", "refuse"], [null, null],
];
const URLS: [string, string][] = [
  ["staging", STAGING], ["live", LIVE], ["staging with path", `${STAGING}/rest/v1`], ["unknown project", "https://aaaaaaaaaaaaaaaaaaaa.supabase.co"],
  ["not https", "http://pwznauyioqykdwodwpvx.supabase.co"], ["other host", "https://pwznauyioqykdwodwpvx.example.com"], ["not a url", "staging"],
];
const results: unknown[] = [];
afterAll(() => require("node:fs").writeFileSync("/tmp/campaign/r2/WS11-isolation.json", JSON.stringify(results, null, 1)));

for (const [appId, kind] of APPS) for (const [label, raw] of URLS) {
  test(`${appId ?? "no app id"} × ${label}`, () => {
    jest.resetModules();
    let created: string | null = null;
    jest.doMock("expo-application", () => ({ applicationId: appId }));
    jest.doMock("@supabase/supabase-js", () => ({ createClient: (u: string) => { created = u; return { auth: { startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn() } }; } }));
    jest.doMock("react-native-url-polyfill/auto", () => ({}));
    jest.doMock("react-native", () => ({ AppState: { addEventListener: jest.fn() }, Platform: { OS: "android" } }));
    jest.doMock("../lib/secureStorage", () => ({ ChunkedSecureStore: {} }));
    jest.doMock("../lib/connectivityLive", () => ({ connectivity: { serverAnswered: jest.fn(), serverFailed: jest.fn() } }));
    jest.doMock("../lib/reachability", () => ({ observedFetch: (f: unknown) => f }));
    process.env.EXPO_PUBLIC_SUPABASE_URL = raw; process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "anon";
    const mod = require("../lib/supabase") as { connectionBlocked: string | null; appVariant: string | null };
    const origin = (() => { try { return new URL(raw.trim()).origin; } catch { return raw.trim(); } })();
    const own = kind === "staging" ? STAGING : kind === "production" ? LIVE : null;
    const expectConnect = kind === null ? origin : own !== null && origin === own && /^https:/.test(raw) ? own : "https://connection-blocked.invalid";
    results.push({ appId, url: label, client: created, blocked: !!mod.connectionBlocked, variant: mod.appVariant });
    expect(created).toBe(expectConnect);
    expect(!!mod.connectionBlocked).toBe(kind !== null && expectConnect === "https://connection-blocked.invalid");
    if (created === LIVE) expect(kind === "production" || kind === null).toBe(true);   // no staging identity ever reaches live
  });
}

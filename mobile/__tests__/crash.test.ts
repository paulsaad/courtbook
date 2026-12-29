const mockInit = jest.fn();
jest.mock("@sentry/react-native", () => ({ init: (o: unknown) => mockInit(o), wrap: (c: unknown) => c, captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), setExtra: jest.fn(), setContext: jest.fn(), setTag: jest.fn(), nativeCrash: jest.fn() }));
let mockChannel: string | undefined;
jest.mock("expo-updates", () => ({ updateId: "upd-1", get channel() { return mockChannel; } }));
jest.mock("expo-application", () => ({ applicationId: "app.courtbook.mobile.staging", nativeApplicationVersion: "0.3.0", nativeBuildVersion: "7" }));
import type { ErrorEvent } from "@sentry/react-native";
import { API_SEGMENTS, KNOWN_CODES, maskEmails, PROBE_VALUES, ROUTE_SEGMENTS, safeText, safeUrl, scrubBreadcrumb, scrubEvent, startCrashReporting } from "../lib/crash";
declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const __dirname: string;
const fs = require("fs") as { readdirSync: (d: string) => string[]; statSync: (p: string) => { isDirectory: () => boolean }; readFileSync: (p: string, e: string) => string };
const path = require("path") as { join: (...p: string[]) => string };

const P = PROBE_VALUES;
const NEEDLES = [P.name, "Probe", "Personname", P.email, "probe.person", P.phone, "70 123 456", "70123456", P.id, P.token, "1.2.3.4", "Bearer", "Pauls-iPhone", "Paul's iPhone", "Asia/Beirut", "device_app_hash"];
const leaks = (v: unknown) => NEEDLES.filter((n) => JSON.stringify(v).includes(n));

/** An event shaped like what the React Native SDK hands to beforeSend, with personal data in every field. */
const dirtyEvent = () => ({
  event_id: "abc123", timestamp: 1, platform: "javascript", level: "error", environment: "staging",
  release: "app.courtbook.mobile.staging@0.3.0+12", dist: "12", sdk: { name: "sentry.javascript.react-native", version: "8.28.0", integrations: ["x"] },
  message: `message for ${P.name} ${P.email}`,
  exception: { values: [{
    type: "Error", value: `Booking failed for ${P.name} (${P.email}, ${P.phone}) id ${P.id}`, mechanism: { type: "generic", handled: true, data: { who: P.name } },
    stacktrace: { frames: [
      { filename: "app:///index.android.bundle", function: "reserve", lineno: 10, colno: 3, in_app: true, vars: { email: P.email }, context_line: `const who = "${P.name}"`, pre_context: [P.phone] },
      { filename: `/data/user/0/app/${P.id}/x.js`, function: `fn ${P.email}`, lineno: 2 },
    ] },
  }] },
  user: { id: "u1", email: P.email, ip_address: "1.2.3.4", username: P.name },
  server_name: "Pauls-iPhone",
  extra: { probe: { name: P.name } },
  tags: { update_id: "01a1fe69-33d3-7615-948d-c7de6efd64e7", probe_name: P.name, event: "x" },
  contexts: {
    device: { name: "Paul's iPhone", model: "iPhone15,2", family: "iOS", timezone: "Asia/Beirut", device_app_hash: "deadbeef" },
    os: { name: "Android", version: "15", kernel_version: "Linux version 6.1 (builder@host)" },
    app: { app_identifier: "app.courtbook.mobile.staging", app_version: "0.3.0", app_build: "12", device_app_hash: "deadbeef", app_start_time: "2026" },
    culture: { locale: "en_LB", timezone: "Asia/Beirut" },
    probe: { phone: P.phone },
    trace: { trace_id: "t" },
  },
  request: { url: `https://x.supabase.co/rest/v1/bookings/${P.id}?client_token=eq.${P.token}`, method: "GET", headers: { Authorization: "Bearer t" }, cookies: { a: "b" }, data: { email: P.email } },
  breadcrumbs: [
    { category: "console", message: `signed in as ${P.name} <${P.email}> ${P.phone}`, level: "log" },
    { category: "touch", message: P.name },
    { category: "ui.click", message: P.name },
    { category: "navigation", data: { from: `/profile?email=${P.email}`, to: `/booking/${P.id}?token=${P.token}` } },
    { category: "fetch", type: "http", data: { method: "POST", url: `https://x.supabase.co/rest/v1/people/${P.email}/${P.id}?phone=${P.phone}`, status_code: 400, body: P.name } },
    { category: "device.event", message: `low memory ${P.name}` },
    { category: "app.lifecycle", data: { state: "foreground" } },
  ],
  modules: { x: "1" },
  fingerprint: [P.name],
  debug_meta: { images: [{ type: "sourcemap", debug_id: "11111111-2222-3333-4444-555555555555", code_file: "app:///index.android.bundle" }, { type: "macho", code_file: `/private/var/containers/Bundle/Application/${P.id}/CourtBook.app/CourtBook` }] },
});

describe("crash reports: no free text, an allowlist of fields (M5 review)", () => {
  it("synthetic personal data in every field: none of it survives", () => {
    const s = scrubEvent(dirtyEvent() as unknown as ErrorEvent);
    expect(leaks(s)).toEqual([]);
    expect(JSON.stringify(s)).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  });

  it("keeps what is needed to fix the bug: release, type, stack, codes, screen path, app/os/device model, update id", () => {
    const s = scrubEvent(dirtyEvent() as unknown as ErrorEvent) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(Object.keys(s).sort()).toEqual(["breadcrumbs", "contexts", "debug_meta", "dist", "environment", "event_id", "exception", "level", "message", "platform", "release", "request", "sdk", "tags", "timestamp"]);
    expect(s.release).toBe("app.courtbook.mobile.staging@0.3.0+12");
    expect(s.message).toBe("[withheld]");
    expect(s.exception.values[0]).toEqual({ type: "Error", value: "[withheld]", mechanism: { type: "generic", handled: true },
      stacktrace: { frames: [{ filename: "app:///index.android.bundle", function: "reserve", lineno: 10, colno: 3, in_app: true }, { filename: "[file]", lineno: 2 }] } });
    expect(s.tags).toEqual({ update_id: "01a1fe69-33d3-7615-948d-c7de6efd64e7" });
    expect(s.contexts).toEqual({ device: { model: "iPhone15,2", family: "iOS" }, os: { name: "Android", version: "15" }, app: { app_identifier: "app.courtbook.mobile.staging", app_version: "0.3.0", app_build: "12" } });
    expect(s.request).toEqual({ url: "https://x.supabase.co/rest/v1/bookings/:id", method: "GET" });
    expect(s.breadcrumbs).toEqual([
      { category: "navigation", data: { from: "/profile", to: "/booking/:id" } },
      { type: "http", category: "fetch", data: { method: "POST", url: "https://x.supabase.co/rest/v1/:id/:id/:id", status_code: 400 } },
    ]);
    expect(s.debug_meta).toEqual({ images: [{ type: "sourcemap", debug_id: "11111111-2222-3333-4444-555555555555", code_file: "app:///index.android.bundle" }] });
    for (const k of ["user", "server_name", "extra", "modules", "fingerprint"]) expect(s[k]).toBeUndefined();
  });

  it("messages: only our fixed messages, known error codes and connection failures pass; everything else is withheld", () => {
    expect(safeText("CourtBook test report (staging)")).toBe("CourtBook test report (staging)");
    expect(safeText("CourtBook privacy probe")).toBe("CourtBook privacy probe");
    expect(safeText("slot_taken")).toBe("slot_taken");
    expect(safeText("Network request failed")).toBe("Network request failed");
    expect(safeText("Minified React error #418; visit https://react.dev/errors/418?args[]=Paul")).toBe("Minified React error #418");
    for (const t of ["Paul", "Couldn't load Rami Haddad", "slot taken for Paul", "duplicate key (email)=(a@b.co)", "+96170123456", undefined, 42]) expect(safeText(t)).toBe("[withheld]");
  });

  it("regression (review 2): a single-word name or a short token is not an error code", () => {
    for (const t of ["rami", "paul", "nour", "georges", "x7k2p9", "abc123", "tok_9f8e7d", "a1b2c3d4", "secret_value", "my_password"]) {
      expect(KNOWN_CODES.has(t)).toBe(false);
      expect(safeText(t)).toBe("[withheld]");
    }
    expect(KNOWN_CODES.size).toBeGreaterThan(20); // the codes come from the app's own tables
  });

  it("URLs are route templates: known host, no query or fragment, only the app's own segments", () => {
    expect(safeUrl("/booking/3f6e2b1c-9a4d-4c2e-8b7f-1a2b3c4d5e6f?token=x#y")).toBe("/booking/:id");
    expect(safeUrl("https://x.supabase.co/rest/v1/rpc/hold_slot")).toBe("https://x.supabase.co/rest/v1/rpc/hold_slot");
    expect(safeUrl("/club/batroun-padel")).toBe("/club/:id");
    expect(safeUrl("/games/post")).toBe("/games/post");
    expect(safeUrl("/coach/12345")).toBe("/:id/:id");
    expect(safeUrl("/u/p@x.com/a")).toBe("/:id/:id/:id");
    expect(safeUrl("/call/+961 70 123 456")).toBe("/:id/:id");
    expect(safeUrl("https://tracker.example.com/rest/v1/bookings")).toBe("https://[host]/:id/:id/:id");
    // scrubbed twice (as the breadcrumb is recorded, then in the report): same result
    for (const u of ["/booking/3f6e2b1c-9a4d-4c2e-8b7f-1a2b3c4d5e6f?t=x", "https://x.supabase.co/rest/v1/people/p@x.com/12345", "/q/Rami Haddad"]) expect(safeUrl(safeUrl(u))).toBe(safeUrl(u));
  });

  it("regression (review 2): short personal-name segments and short tokens do not survive in a URL", () => {
    for (const seg of ["Rami", "rami", "Nour", "paul", "Georges", "x7k2p9", "ab12", "tok_9f8e", "Rami-Haddad", "r.haddad"]) {
      expect(safeUrl(`/club/${seg}`)).toBe("/club/:id");
      expect(safeUrl(`/${seg}`)).toBe("/:id");
      expect(safeUrl(`https://x.supabase.co/rest/v1/${seg}`)).toBe("https://x.supabase.co/rest/v1/:id");
      expect(safeUrl(`https://x.supabase.co/rest/v1/profiles/${seg}`)).toBe("https://x.supabase.co/rest/v1/profiles/:id");
    }
  });

  it("device fields each have their own rule: a name or short word in any field is dropped", () => {
    const e = scrubEvent({ contexts: {
      os: { name: "Rami", version: "rami", build: "Rami Haddad" },
      device: { family: "Nour", model: "Rami", model_id: "paul", arch: "Rami", manufacturer: "samsung", brand: "Rami", simulator: "no", name: "Rami's phone" },
      app: { app_identifier: "com.other.app", app_version: "rami", app_build: "x7k2" },
      runtime: { name: "Rami", version: "rami" },
      react_native_context: { js_engine: "Rami", react_native_version: "paul", hermes_version: "x", expo: "yes" },
    } } as unknown as ErrorEvent) as unknown as Record<string, unknown>;
    expect(e.contexts).toBeUndefined();
    const ok = scrubEvent({ contexts: { os: { name: "iOS", version: "18.1", build: "22B83" }, device: { family: "iOS", model: "iPhone15,2", arch: "arm64e", simulator: false } } } as unknown as ErrorEvent) as unknown as Record<string, unknown>;
    expect(ok.contexts).toEqual({ os: { name: "iOS", version: "18.1", build: "22B83" }, device: { family: "iOS", model: "iPhone15,2", arch: "arm64e", simulator: false } });
  });

  it("exception type: an error class name only, never a bare word", () => {
    const t = (type: string) => (scrubEvent({ exception: { values: [{ type, value: "x" }] } } as unknown as ErrorEvent) as unknown as { exception: { values: { type: string }[] } }).exception.values[0].type;
    expect(t("TypeError")).toBe("TypeError");
    expect(t("AuthApiError")).toBe("AuthApiError");
    expect(t("Rami")).toBe("Error");
    expect(t("paul")).toBe("Error");
  });

  it("the allowlists follow the code: every screen in mobile/app and every table and RPC the app calls is listed", () => {
    const root = path.join(__dirname, "..");
    const screens = new Set<string>();
    (function walk(d: string) {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        if (fs.statSync(p).isDirectory()) { if (!f.startsWith("(") && !f.startsWith("[")) screens.add(f); walk(p); }
        // "+" files are Expo Router hooks, not screens (+native-intent rewrites incoming links; it renders nothing)
        else if (/\.tsx$/.test(f) && !f.startsWith("_") && !f.startsWith("[") && !f.startsWith("+") && f !== "index.tsx") screens.add(f.replace(/\.tsx$/, ""));
      }
    })(path.join(root, "app"));
    expect([...screens].filter((x) => !ROUTE_SEGMENTS.has(x))).toEqual([]);
    const calls = new Set<string>();
    (function walk(d: string) {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        if (fs.statSync(p).isDirectory()) { if (!["node_modules", "__tests__", "e2e", "scripts", "android", "ios", ".expo"].includes(f)) walk(p); }
        else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) {
          const t = fs.readFileSync(p, "utf8");
          for (const m of t.matchAll(/\brpc\(\s*["'`]([a-z_0-9]+)/g)) calls.add(m[1]);
          for (const m of t.matchAll(/\.from\(\s*["'`]([a-z_0-9]+)/g)) calls.add(m[1]);
        }
      }
    })(root);
    expect([...calls].filter((x) => !API_SEGMENTS.has(x))).toEqual([]);
    expect(calls.size).toBeGreaterThan(30);
  });

  it("breadcrumbs are filtered as they are recorded (so the native layer's copy is clean too): navigation and HTTP only", () => {
    expect(scrubBreadcrumb({ category: "console", message: P.email })).toBeNull();
    expect(scrubBreadcrumb({ category: "touch", message: "Emma Tester" })).toBeNull();
    expect(scrubBreadcrumb({ category: "ui.click", message: "x" })).toBeNull();
    expect(scrubBreadcrumb({ category: "device.event", message: "x" })).toBeNull();
    expect(scrubBreadcrumb({ message: `free text ${P.name}` })).toBeNull();
    expect(scrubBreadcrumb({ category: "navigation", data: { to: `/booking/${P.id}` } })).toEqual({ category: "navigation", data: { from: undefined, to: "/booking/:id" } });
    expect(scrubBreadcrumb({ category: "fetch", data: { method: "Rami", url: "/x" } })?.data?.method).toBeUndefined();
  });

  it("maskEmails still masks addresses in any value", () => {
    expect(maskEmails({ a: ["x@y.co"] })).toEqual({ a: ["[email]"] });
  });
});

describe("configuration", () => {
  beforeEach(() => mockInit.mockClear());

  it("is off without a DSN", () => {
    expect(startCrashReporting("")).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();
  });

  it("tags the app, version, build and update; no default personal data, no sessions, no automatic native breadcrumbs", () => {
    expect(startCrashReporting("https://key@o1.ingest.sentry.io/2")).toBe(true);
    const o = mockInit.mock.calls[0][0];
    expect(o).toMatchObject({
      environment: "staging", release: "app.courtbook.mobile.staging@0.3.0+7", dist: "7", initialScope: { tags: { update_id: "upd-1" } },
      sendDefaultPii: false, attachScreenshot: false, attachViewHierarchy: false, attachThreads: false, tracesSampleRate: 0,
      enableAutoSessionTracking: false, enableAutoBreadcrumbTracking: false, enableNetworkBreadcrumbs: false, enableNetworkEventBreadcrumbs: false,
      enableSystemEventBreadcrumbs: false, enableAppComponentBreadcrumbs: false, enableActivityLifecycleBreadcrumbs: false,
      enableAppLifecycleBreadcrumbs: false, enableCaptureFailedRequests: false,
    });
    expect(leaks(o.beforeSend(dirtyEvent()))).toEqual([]);
    expect(o.beforeBreadcrumb({ category: "console", message: P.email })).toBeNull();
  });
});

describe("F4: closed-test reports have their own environment", () => {
  const { crashEnvironment } = jest.requireActual("../lib/crash");
  it("the closed-test channel is never filed as production, whatever the bundle", () => {
    expect(crashEnvironment("production", "closedtest")).toBe("closedtest");
    expect(crashEnvironment("staging", "closedtest")).toBe("closedtest");
  });
  it("every other build keeps its bundle's environment", () => {
    expect(crashEnvironment("production", "production")).toBe("production");
    expect(crashEnvironment("production", null)).toBe("production");
    expect(crashEnvironment("pilot", "pilot")).toBe("pilot");
    expect(crashEnvironment("staging", "staging")).toBe("staging");
    expect(crashEnvironment(null, null)).toBe("development");
  });
  it("startCrashReporting reads the installed channel: on the closedtest channel the environment is closedtest", () => {
    mockChannel = "closedtest";
    try {
      mockInit.mockClear();
      expect(startCrashReporting("https://key@o1.ingest.sentry.io/2")).toBe(true);
      expect(mockInit.mock.calls[0][0].environment).toBe("closedtest");
    } finally { mockChannel = undefined; }
  });
});

describe("#196 review: the Google sign-in diagnostic is a fixed message", () => {
  it("both messages are on the safe list, so they pass the filter as written and nothing else does", () => {
    const { SAFE_MESSAGES } = jest.requireActual("../lib/crash");
    expect(SAFE_MESSAGES.has("Google sign-in: return without a code")).toBe(true);
    expect(SAFE_MESSAGES.has("Google sign-in: return to another address")).toBe(true);
  });
});
describe("#196 review: diagnostics reach Sentry only through the fixed messages", () => {
  it("reportDiagnostic sends one of the two safe messages", () => {
    const Sentry = jest.requireMock("@sentry/react-native");
    const { reportDiagnostic } = jest.requireActual("../lib/crash");
    reportDiagnostic("google_return_no_code");
    reportDiagnostic("google_return_wrong_place");
    expect(Sentry.captureMessage).toHaveBeenNthCalledWith(1, "Google sign-in: return without a code", "warning");
    expect(Sentry.captureMessage).toHaveBeenNthCalledWith(2, "Google sign-in: return to another address", "warning");
  });
  it("WS1 (8 Dec): the payment-status contradiction is a fixed message that survives scrubbing, with nothing else", () => {
    const Sentry = jest.requireMock("@sentry/react-native");
    const { reportDiagnostic, scrubEvent } = jest.requireActual("../lib/crash");
    Sentry.captureMessage.mockClear();
    reportDiagnostic("payment_status_contradiction");
    expect(Sentry.captureMessage).toHaveBeenCalledWith("Payment status: awaiting payment after a succeeded attempt", "warning");
    expect(scrubEvent({ message: "Payment status: awaiting payment after a succeeded attempt" }).message).toBe("Payment status: awaiting payment after a succeeded attempt");
  });
});

// WS49 (11 Dec): 0.9.0 club data never leaves the phone in an error report: guest name and phone, a staff note,
// an amount, a booking id in a desk route, a payment request id, and the shapes of the new desk functions.
describe("0.9.0 club workspace data in error reports", () => {
  const guest = "Nadine Haddad", phone = "+961 71 555 012", note = "Pays cash next week, key under the mat";
  const booking = "8c1f2e3d-4b5a-4c6d-9e8f-0a1b2c3d4e5f", req = "11111111-2222-4333-8444-555555555555";
  const all = (v: unknown) => JSON.stringify(v);
  it("messages, exception values, breadcrumbs and routes keep none of it", () => {
    const e = scrubEvent({
      message: `Walk-in for ${guest} ${phone} failed`,
      exception: { values: [{ type: "Error", value: `note "${note}" too long for booking ${booking}` }] },
      request: { url: `matchslot-staging://desk/booking/${booking}?note=${encodeURIComponent(note)}` },
      extra: { guest, phone, note, amount: "350000 LBP", request_id: req },
      breadcrumbs: [
        { category: "navigation", data: { from: `/desk/booking/${booking}`, to: `/desk/money?guest=${encodeURIComponent(guest)}` } },
        { category: "fetch", type: "http", data: { method: "POST", url: `https://x.supabase.co/rest/v1/rpc/add_booking_note?id=${booking}`, status_code: 400, body: note } },
        { category: "console", message: `collect 350000 for ${guest}` },
      ],
    } as unknown as ErrorEvent);
    const out = all(e);
    for (const secret of [guest, "Nadine", "Haddad", phone, "555 012", note, "key under the mat", booking, req, "350000"]) expect(out).not.toContain(secret);
    expect(out).toContain("add_booking_note");   // the function name survives (allowlisted), its arguments do not
  });
  it("a desk route keeps only known segments", () => {
    expect(safeUrl(`/desk/booking/${booking}`)).not.toContain(booking);
    expect(safeUrl("/desk/staff-close")).toBe("/desk/staff-close");
  });
});

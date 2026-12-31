// D6 (Paul, 26 Dec, approved): one map failure event per failure, carrying the category and the app version only.
// Never coordinates, area, tile or style addresses, a search, user or device identifiers, or the raw error text.
jest.mock("@sentry/react-native", () => ({ init: jest.fn(), wrap: (c: unknown) => c, captureException: jest.fn(), captureMessage: jest.fn(), addBreadcrumb: jest.fn(), setExtra: jest.fn(), setContext: jest.fn(), setTag: jest.fn(), nativeCrash: jest.fn() }));
jest.mock("expo-updates", () => ({ updateId: "upd-1", channel: "staging" }));
jest.mock("expo-application", () => ({ applicationId: "app.matchslot.mobile.staging", nativeApplicationVersion: "0.9.0", nativeBuildVersion: "7" }));
import type { ErrorEvent } from "@sentry/react-native";
import * as Sentry from "@sentry/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAP_FAILURE_MESSAGES, reportDiagnostic, scrubEvent } from "../lib/crash";
import { diagnose, mapFailureDiagnostic, setDiagnosticReporter } from "../lib/diagnostics";

const UPDATE = "01a2a4ff-c3ff-7000-8000-000000000001";

/** Everything a careless report could carry: none of it may leave the phone. */
function richEvent(message: string): ErrorEvent {
  return {
    event_id: "e1", timestamp: 1767000000, environment: "staging", release: "app.matchslot.mobile.staging@0.9.0+7", dist: "7",
    platform: "javascript", level: "error", sdk: { name: "sentry.javascript.react-native", version: "6.0.0" },
    message,
    tags: { update_id: UPDATE, area: "Batroun", search: "zahle" },
    user: { id: "user-123", email: "p@example.com", ip_address: "10.0.0.1" },
    extra: { lat: 34.4367, lng: 35.8497, zoom: 11, style: "https://tiles.example.com/style.json?key=SECRET" },
    contexts: { device: { model: "SM-S918B", id: "device-abc" }, os: { name: "Android", version: "14" }, app: { app_identifier: "x" } },
    breadcrumbs: [{ category: "navigation", data: { from: "/", to: "/courts" } }, { category: "http", data: { method: "GET", url: "https://tiles.example.com/12/2450/1600.pbf", status_code: 503 } }],
    request: { url: "https://tiles.example.com/12/2450/1600.pbf", method: "GET" },
    exception: { values: [{ type: "Error", value: "Failed to load tile 12/2450/1600 at 34.43,35.84" }] },
    fingerprint: ["x"], server_name: "phone",
  } as unknown as ErrorEvent;
}

describe("map failure reporting (D6)", () => {
  it("each failure category maps to its own fixed diagnostic", () => {
    expect(mapFailureDiagnostic("style")).toBe("map_failed_style");
    expect(mapFailureDiagnostic("timeout")).toBe("map_failed_timeout");
    expect(mapFailureDiagnostic("stopped")).toBe("map_failed_stopped");
  });

  it("the report is one fixed message per category, nothing passed from the map", () => {
    (Sentry.captureMessage as jest.Mock).mockClear();
    reportDiagnostic("map_failed_style"); reportDiagnostic("map_failed_timeout"); reportDiagnostic("map_failed_stopped");
    expect((Sentry.captureMessage as jest.Mock).mock.calls).toEqual([["Map failed: style", "warning"], ["Map failed: timeout", "warning"], ["Map failed: stopped", "warning"]]);
    expect([...MAP_FAILURE_MESSAGES]).toEqual(["Map failed: style", "Map failed: timeout", "Map failed: stopped"]);
  });

  it.each([...MAP_FAILURE_MESSAGES])("the event that leaves the phone is exactly the category and the app version: %s", (m) => {
    expect(scrubEvent(richEvent(m))).toEqual({
      event_id: "e1", timestamp: 1767000000, environment: "staging",
      release: "app.matchslot.mobile.staging@0.9.0+7", dist: "7", tags: { update_id: UPDATE },
      level: "warning", message: m,
    });
  });

  it("no coordinate, area, address, search, identifier or error text survives", () => {
    const out = JSON.stringify(scrubEvent(richEvent("Map failed: stopped")));
    for (const bad of ["34.43", "35.84", "Batroun", "zahle", "tiles.example.com", "SECRET", "user-123", "p@example.com", "10.0.0.1", "device-abc", "SM-S918B", "Failed to load", "/courts", "breadcrumbs", "contexts", "exception", "request", "user", "extra"])
      expect(out).not.toContain(bad);
  });

  it("an update ID that is not an ID is dropped", () => {
    const e = richEvent("Map failed: timeout") as unknown as { tags: Record<string, string> };
    e.tags.update_id = "Batroun 34.43";
    expect(scrubEvent(e as unknown as ErrorEvent)).not.toHaveProperty("tags");
  });

  it("other events are scrubbed as before (the map rule does not widen anything)", () => {
    const out = scrubEvent(richEvent("Map: failed while drawing, list shown")) as unknown as Record<string, unknown>;
    expect(out.message).toBe("Map: failed while drawing, list shown");
    expect(JSON.stringify(out)).not.toMatch(/user-123|p@example\.com|34\.43|SECRET|Batroun/);
  });

  it("ClubMap reports once, at the moment the map turns failed, with the category only (through the per-run cap)", () => {
    const src = readFileSync(join(__dirname, "../components/ClubMap.tsx"), "utf8");
    expect(src).not.toMatch(/diagnose\(/);
    expect(src.match(/reportMapFailure\(/g)).toHaveLength(1);
    expect(src).toMatch(/if \(after\.phase === "failed" && before\.phase !== "failed"\) \{[^}]*reportMapFailure\(after\.why\); onLoadError\(after\.why\); return; \}/);
  });

  describe("A9: at most three map events per app run, counted in memory", () => {
    const { reportMapFailure, resetMapReportsForTest, MAP_REPORTS_PER_RUN } = require("../lib/diagnostics");
    afterEach(() => { setDiagnosticReporter(null); resetMapReportsForTest(); });
    it("repeated failures and retries: three sent, the rest dropped", () => {
      const sent: string[] = [];
      setDiagnosticReporter((d) => sent.push(d));
      const results = ["style", "timeout", "stopped", "style", "timeout", "stopped", "style"].map((w) => reportMapFailure(w));
      expect(MAP_REPORTS_PER_RUN).toBe(3);
      expect(results).toEqual([true, true, true, false, false, false, false]);
      expect(sent).toEqual(["map_failed_style", "map_failed_timeout", "map_failed_stopped"]);
    });
    it("crash reporting off: nothing sent and nothing counted (turning it on later still allows three)", () => {
      setDiagnosticReporter(null);
      expect([1, 2, 3, 4].map(() => reportMapFailure("style"))).toEqual([false, false, false, false]);
      const sent: string[] = [];
      setDiagnosticReporter((d) => sent.push(d));
      [1, 2, 3, 4].forEach(() => reportMapFailure("stopped"));
      expect(sent).toHaveLength(3);
    });
    it("the count is in memory only (no storage call in the diagnostics module)", () => {
      const src = readFileSync(join(__dirname, "../lib/diagnostics.ts"), "utf8");
      expect(src).not.toMatch(/SecureStore|AsyncStorage|localStorage|setItem/);
    });
  });

  it("without crash reporting (no reporter registered) nothing is sent", () => {
    const seen: string[] = [];
    setDiagnosticReporter(null);
    diagnose("map_failed_style");
    setDiagnosticReporter((d) => seen.push(d));
    diagnose("map_failed_stopped");
    setDiagnosticReporter(null);
    expect(seen).toEqual(["map_failed_stopped"]);
  });
});

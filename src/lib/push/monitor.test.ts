import { describe, expect, it } from "vitest";
import { PUSH_MONITOR_CONFIG, PUSH_SCHEDULE, runHealthy } from "./monitor";

describe("push sender monitor (0.9.0)", () => {
  it("the monitored schedule is every minute, as the push-send schedule prepared for activation (#468)", () => {
    expect(PUSH_SCHEDULE).toBe("* * * * *");
    expect(PUSH_MONITOR_CONFIG.schedule).toEqual({ type: "crontab", value: "* * * * *" });
  });
  it("a stopped scheduler is reported within minutes: the margin covers Pro's 1-minute jitter, no more", () => {
    expect(PUSH_MONITOR_CONFIG.checkinMargin).toBeGreaterThan(1);
    expect(PUSH_MONITOR_CONFIG.checkinMargin).toBeLessThanOrEqual(5);
    expect(PUSH_MONITOR_CONFIG.maxRuntime).toBeGreaterThanOrEqual(1);   // the route stops at 60 s
  });
  it("healthy only when prepare answered and no step failed", () => {
    expect(runHealthy({ prepared: { busy: false } }, 0)).toBe(true);
    expect(runHealthy({ prepared: null }, 0)).toBe(false);
    expect(runHealthy({ prepared: { busy: false } }, 1)).toBe(false);
    expect(runHealthy(null, 0)).toBe(false);
  });
});

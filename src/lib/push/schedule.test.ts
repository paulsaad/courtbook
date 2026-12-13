// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The push sender schedule (activation step 3, docs/notifications/PUSH-SENDER.md §4). Vercel Schedules on Pro run at
 * most every minute with a 1-minute jitter window by default (verified on the paul-bc50 team, 13 Dec: Pro plan).
 * The schedule only calls the route; the route still sends nothing unless PUSH_ENABLED = "1" and both server-only
 * credentials are set on that Vercel project, and it refuses any caller without the project's CRON_SECRET.
 */
const root = join(__dirname, "..", "..", "..");
const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));

describe("vercel.json push-send schedule", () => {
  it("calls the sender route with GET once a minute, with the plan's default jitter", () => {
    const s = config.schedules["push-send"];
    expect(Object.keys(s).sort()).toEqual(["path", "requestMethod", "schedule"]);
    expect(s).toEqual({ schedule: "* * * * *", path: "/api/internal/push/send", requestMethod: "GET" });
    expect(s).not.toHaveProperty("jitter");
  });
  it("the route it calls is bearer-guarded and behind the kill switch", () => {
    const route = readFileSync(join(root, "src", "app", "api", "internal", "push", "send", "route.ts"), "utf8");
    expect(route).toMatch(/bearerMatches\(request\.headers\.get\("authorization"\), process\.env\.CRON_SECRET\)/);
    expect(route).toMatch(/process\.env\.PUSH_ENABLED !== "1"/);
    expect(route.indexOf("CRON_SECRET")).toBeLessThan(route.indexOf("PUSH_ENABLED"));
  });
  it("the route's own run fits inside two schedule slots (overlap is answered busy by the database)", () => {
    const route = readFileSync(join(root, "src", "app", "api", "internal", "push", "send", "route.ts"), "utf8");
    expect(route).toMatch(/export const maxDuration = 60;/);
  });
});

/**
 * WS6 (8 Dec): the proposed freshness labels (lib/timeLabels.ts, not used by any screen yet) and the audit of where
 * the app shows a clock in the PHONE's zone today. The audit fails if a new device-zone clock appears unnoticed.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { clockLabel, relativeAge, updatedLabel, updatedPhrase } from "../lib/timeLabels";
import { describeFreshness } from "../lib/freshness";

const at = (iso: string) => Date.parse(iso);

describe("clockLabel: Beirut time, labelled only when the phone would show another clock", () => {
  it("a phone in Lebanon reads exactly as today (no label), summer and winter", () => {
    expect(clockLabel(at("2026-07-01T11:05:00Z"), "Asia/Beirut")).toBe("14:05");     // EEST, UTC+3
    expect(clockLabel(at("2026-12-08T12:05:00Z"), "Asia/Beirut")).toBe("14:05");     // EET, UTC+2
  });
  it("a phone in another zone gets the Beirut clock, labelled", () => {
    expect(clockLabel(at("2026-12-08T12:05:00Z"), "Europe/Paris")).toBe("14:05 Beirut time");
    expect(clockLabel(at("2026-12-08T12:05:00Z"), "America/New_York")).toBe("14:05 Beirut time");
    expect(clockLabel(at("2026-12-08T12:05:00Z"), "Asia/Dubai")).toBe("14:05 Beirut time");
  });
  it("a zone with the same clock at that instant (Athens in winter and summer: same rules) needs no label", () => {
    expect(clockLabel(at("2026-12-08T12:05:00Z"), "Europe/Athens")).toBe("14:05");
  });
  it("DST edges: the label follows the instant, not the zone's name (Beirut and Athens change on different days some years)", () => {
    // whatever the year's rules, the label appears iff the two clocks differ at that instant
    for (const iso of ["2026-03-28T22:30:00Z", "2026-03-29T01:30:00Z", "2026-10-24T22:30:00Z", "2026-10-25T01:30:00Z"]) {
      const beirut = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Beirut", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
      const athens = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Athens", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
      expect(clockLabel(at(iso), "Europe/Athens")).toBe(beirut === athens ? beirut : `${beirut} Beirut time`);
    }
  });
  it("an unknown zone name is always labelled (never a wrong unlabelled clock)", () => {
    expect(clockLabel(at("2026-12-08T12:05:00Z"), "Not/AZone")).toBe("14:05 Beirut time");
  });
});

describe("relativeAge and updatedLabel", () => {
  const t0 = at("2026-12-08T12:00:00Z");
  it("relative under an hour, singular and plural, a clock moved backwards reads 'just now'", () => {
    expect(relativeAge(t0, t0 + 10_000)).toBe("Updated just now");
    expect(relativeAge(t0, t0 + 60_000)).toBe("Updated 1 minute ago");
    expect(relativeAge(t0, t0 + 2 * 60_000 + 5_000)).toBe("Updated 2 minutes ago");
    expect(relativeAge(t0, t0 - 30_000)).toBe("Updated just now");
    expect(relativeAge(t0, t0 + 60 * 60_000)).toBeNull();
  });
  it("older, or offline: the labelled Beirut clock", () => {
    expect(updatedLabel(t0, t0 + 2 * 3_600_000, "Asia/Beirut")).toBe("Updated at 14:00");
    expect(updatedLabel(t0, t0 + 2 * 60_000, "Europe/London", true)).toBe("Updated at 14:00 Beirut time");
  });
});

describe("audit: no clock is shown in the PHONE's zone (app/080-freshness)", () => {
  it("exactly these files format a clock with the device zone", () => {
    const root = join(__dirname, "..");
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (["node_modules", "__tests__", "e2e", "scripts", ".expo"].includes(f)) continue;
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && /\bd\.getHours\(\)|toLocaleTimeString\(/.test(readFileSync(p, "utf8"))) hits.push(relative(root, p));
      }
    };
    for (const d of ["app", "components", "lib"]) walk(join(root, d));
    // app/080-freshness: the four phone-zone clocks are replaced by updatedPhrase (relative, else Beirut time, labelled)
    expect(hits.sort()).toEqual([]);
  });
});

describe("updatedPhrase and the freshness line: stale data, clock changes, future stamps, resume", () => {
  const t0 = Date.parse("2026-12-08T12:00:00Z");
  it("stale data: relative for the first hour, then the Beirut clock, labelled only away from Lebanon", () => {
    expect(updatedPhrase(t0, t0 + 30_000, "Asia/Beirut")).toBe("less than a minute ago");
    expect(updatedPhrase(t0, t0 + 59 * 60_000, "Asia/Beirut")).toBe("59 minutes ago");
    expect(updatedPhrase(t0, t0 + 3 * 3_600_000, "Asia/Beirut")).toBe("at 14:00");
    expect(updatedPhrase(t0, t0 + 3 * 3_600_000, "Europe/London")).toBe("at 14:00 Beirut time");
  });
  it("a read stamped in the future (the phone's clock moved back): the newest wording, never a negative age", () => {
    expect(updatedPhrase(t0 + 10 * 60_000, t0, "Asia/Beirut")).toBe("less than a minute ago");
    expect(describeFreshness({ lastSuccessAt: t0 + 10 * 60_000, now: t0, fetching: false, failedSinceSuccess: false, deviceTz: "Asia/Beirut" }).text).toBe("Checked just now");
  });
  it("the phone's clock jumps forward a day: the absolute Beirut time of the read, which stays true", () => {
    expect(updatedPhrase(t0, t0 + 86_400_000, "Asia/Beirut")).toBe("at 14:00");
    expect(describeFreshness({ lastSuccessAt: t0, now: t0 + 86_400_000, fetching: false, failedSinceSuccess: false, deviceTz: "Asia/Beirut" }).text).toBe("Times updated at 14:00 · pull to refresh");
  });
  it("resume after an hour in the background: the next render ages the label (no stale 'just now')", () => {
    const before = describeFreshness({ lastSuccessAt: t0, now: t0 + 5_000, fetching: false, failedSinceSuccess: false, deviceTz: "Asia/Beirut" }).text;
    const after = describeFreshness({ lastSuccessAt: t0, now: t0 + 61 * 60_000, fetching: false, failedSinceSuccess: false, deviceTz: "Asia/Beirut" }).text;
    expect([before, after]).toEqual(["Checked just now", "Times updated at 14:00 · pull to refresh"]);
  });
  it("no successful read recorded: 'earlier', never an invented time", () => {
    expect(updatedPhrase(0, t0, "Asia/Beirut")).toBe("earlier");
    expect(updatedPhrase(Number.NaN, t0, "Asia/Beirut")).toBe("earlier");
  });
});

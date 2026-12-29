/**
 * WS6 (8 Dec): the proposed freshness labels (lib/timeLabels.ts, not used by any screen yet) and the audit of where
 * the app shows a clock in the PHONE's zone today. The audit fails if a new device-zone clock appears unnoticed.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { clockLabel, relativeAge, updatedLabel } from "../lib/timeLabels";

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

describe("audit: clocks shown in the PHONE's zone today (each must move to clockLabel if the proposal is adopted)", () => {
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
    expect(hits.sort()).toEqual(["app/(tabs)/bookings.tsx", "app/booking/[id].tsx", "components/game/FindAGameScreen.tsx", "lib/freshness.ts"]);
  });
});

describe("D4 zoneNote: one line when the phone's clock differs from the club's", () => {
  const { zoneNote } = require("../lib/timeLabels");
  const t = Date.parse("2026-12-26T12:05:00Z");                       // 14:05 in Beirut (EET)
  it("a phone in Lebanon sees nothing (unchanged screen)", () => {
    expect(zoneNote("Asia/Beirut", "Asia/Beirut", t)).toBeNull();
  });
  it("a zone that happens to show the same clock sees nothing", () => {
    expect(zoneNote("Asia/Beirut", "Europe/Athens", t)).toBeNull();    // also UTC+2 in December
  });
  it("a tester in India is told the times are Lebanon time, with the clock there", () => {
    expect(zoneNote("Asia/Beirut", "Asia/Kolkata", t)).toBe("Times are Lebanon time (now 14:05 there)");
  });
  it("unknown or missing phone zone: labelled (never wrong, only redundant)", () => {
    expect(zoneNote("Asia/Beirut", "Not/AZone", t)).toBe("Times are Lebanon time (now 14:05 there)");
    expect(zoneNote("Asia/Beirut", null, t)).toBe("Times are Lebanon time (now 14:05 there)");
  });
  it("another club zone is named generically", () => {
    expect(zoneNote("Europe/Paris", "Asia/Beirut", t)).toBe("Times are the club's local time (now 13:05 there)");
  });
});

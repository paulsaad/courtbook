/**
 * Lebanon formats (§8, 7 Dec): the club's time zone across Beirut's midnight clock changes, the day list at midnight,
 * USD amounts, Lebanese and international phone numbers (Arabic-Indic digits too), WhatsApp links, Arabic and mixed
 * names. The whole suite also runs with the phone set to Stockholm, Beirut and Los Angeles (TZ=…): a player abroad
 * sees the court's time, not their own.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { formatInTimeZone } from "date-fns-tz";
import { clubLocalToUtc, hhmm, nextDayStart } from "@shared/time";
import { normalizePhone, toAsciiDigits, waNumber } from "@shared/phone";
import { bookingDays } from "../lib/days";
import { money } from "../lib/queries";
import { whatsappLink } from "../lib/coaches";

const BEIRUT = "Asia/Beirut";
afterEach(() => jest.useRealTimers());

describe("Beirut's clock changes are at midnight", () => {
  it("spring forward (28 March 2027): 10:00 is 07:00Z that day, 08:00Z the day before; the day starts at 01:00", () => {
    expect(clubLocalToUtc("2027-03-27", "10:00", BEIRUT).toISOString()).toBe("2027-03-27T08:00:00.000Z");
    expect(clubLocalToUtc("2027-03-28", "10:00", BEIRUT).toISOString()).toBe("2027-03-28T07:00:00.000Z");
    const start = nextDayStart("2027-03-27", BEIRUT);
    expect(formatInTimeZone(start, BEIRUT, "yyyy-MM-dd HH:mm")).toBe("2027-03-28 01:00");
  });
  it("fall back (31 October 2027): 10:00 is 08:00Z; closing at 24:00 is the next day's first instant", () => {
    expect(clubLocalToUtc("2027-10-31", "10:00", BEIRUT).toISOString()).toBe("2027-10-31T08:00:00.000Z");
    expect(clubLocalToUtc("2027-10-30", "10:00", BEIRUT).toISOString()).toBe("2027-10-30T07:00:00.000Z");
    expect(formatInTimeZone(clubLocalToUtc("2027-10-30", "24:00", BEIRUT), BEIRUT, "yyyy-MM-dd HH:mm")).toBe("2027-10-31 00:00");
  });
  it("a court time is shown in the club's zone whatever the phone's zone", () => {
    expect(hhmm("2027-03-28T07:00:00Z", BEIRUT)).toBe("10:00");
    expect(hhmm("2026-12-08T16:00:00Z", BEIRUT)).toBe("18:00");
  });
});

describe("the day list rolls over at Beirut's midnight, not the phone's", () => {
  it.each([
    ["21:59Z in winter is still the 8th in Beirut", "2026-12-08T21:59:00Z", "2026-12-08"],
    ["22:00Z in winter is the 9th in Beirut (Stockholm is still on the 8th)", "2026-12-08T22:00:00Z", "2026-12-09"],
    ["the night of the spring change", "2027-03-27T22:30:00Z", "2027-03-28"],
    ["the night of the autumn change: 23:30 in the repeated hour is still the 30th", "2027-10-30T21:30:00Z", "2027-10-30"],
    ["the night of the autumn change: 00:30 is the 31st", "2027-10-30T22:30:00Z", "2027-10-31"],
  ])("%s", (_n, now, today) => {
    jest.useFakeTimers({ now: new Date(now) });
    const days = bookingDays(BEIRUT);
    expect(days[0].key).toBe(today);
    expect(new Set(days.map((d) => d.key)).size).toBe(days.length);          // 15 distinct consecutive days
    for (let i = 1; i < days.length; i++) expect(Date.parse(days[i].key) - Date.parse(days[i - 1].key)).toBe(86400_000);
  });
});

describe("USD amounts", () => {
  it("whole dollars without decimals, cents with two, never floating-point noise", () => {
    expect(money(30)).toBe("$30");
    expect(money(30.5)).toBe("$30.50");
    expect(money(0.1 + 0.2)).toBe("$0.30");
    expect(money(2)).toBe("$2");
  });
});

describe("phone numbers", () => {
  it.each([
    ["03 123 456", "+9613123456"], ["70 123 456", "+96170123456"], ["81 123 456", "+96181123456"], ["01 234 567", "+9611234567"],
    ["+961 3 123 456", "+9613123456"], ["+961 03 123 456", "+9613123456"], ["00961 70 123 456", "+96170123456"],
    ["+46 70 123 45 67", "+46701234567"], ["0049 7633 50623", "+49763350623"],
    ["٠٣ ١٢٣ ٤٥٦", "+9613123456"], ["٧٠١٢٣٤٥٦", "+96170123456"], ["۰۳ ۱۲۳ ۴۵۶", "+9613123456"],
  ])("%s → %s", (raw, e164) => expect(normalizePhone(raw)).toBe(e164));
  it.each(["070 123 45 67", "12", "abc", ""])("%s is not taken as a number (an international number needs its +)", (raw) => expect(normalizePhone(raw)).toBeNull());
  it("Arabic-Indic digits become 0-9 and nothing else changes", () => {
    expect(toAsciiDigits("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹ abc")).toBe("0123456789 0123456789 abc");
  });
  it("WhatsApp links carry digits only, and Arabic text is encoded", () => {
    expect(waNumber("+96170123456")).toBe("96170123456");
    const link = whatsappLink({ name: "رامي", whatsapp: "٧٠ ١٢٣ ٤٥٦" }, "نادي البترون", "سارة Haddad")!;
    expect(link.startsWith("https://wa.me/96170123456?text=")).toBe(true);
    expect(decodeURIComponent(link.split("text=")[1])).toMatch(/سارة Haddad/);
  });
});

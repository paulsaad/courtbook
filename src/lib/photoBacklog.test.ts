import { describe, expect, it } from "vitest";
import { LATE_HOURS, backlogText, photoBacklog } from "./photoBacklog";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

describe("photo moderation backlog", () => {
  it("nothing waiting", () => {
    expect(photoBacklog([], NOW)).toEqual({ count: 0, oldestHours: 0, late: false });
    expect(photoBacklog(null, NOW).count).toBe(0);
    expect(backlogText(photoBacklog([], NOW))).toBe("No photos waiting for review");
  });
  it("counts every waiting photo and ages the oldest", () => {
    const b = photoBacklog([{ uploaded_at: ago(2) }, { uploaded_at: ago(5.5) }, { uploaded_at: ago(0.2) }], NOW);
    expect(b).toEqual({ count: 3, oldestHours: 5, late: false });
    expect(backlogText(b)).toBe("3 photos waiting for review · oldest 5 h");
  });
  it("is late from 24 hours", () => {
    expect(photoBacklog([{ uploaded_at: ago(LATE_HOURS - 0.1) }], NOW).late).toBe(false);
    expect(photoBacklog([{ uploaded_at: ago(LATE_HOURS) }], NOW).late).toBe(true);
  });
  it("one photo, under an hour", () => {
    expect(backlogText(photoBacklog([{ uploaded_at: ago(0.5) }], NOW))).toBe("1 photo waiting for review · oldest under 1 h");
  });
  it("an unreadable time still counts the photo and says the age is unavailable, never 'under 1 h'", () => {
    const b = photoBacklog([{ uploaded_at: "not a time" }], NOW);
    expect(b).toEqual({ count: 1, oldestHours: null, late: false });
    expect(backlogText(b)).toBe("1 photo waiting for review · age unavailable");
  });
  it("one unreadable time among readable ones: the oldest is unknown, a known late wait is still late", () => {
    const b = photoBacklog([{ uploaded_at: ago(30) }, { uploaded_at: "" }], NOW);
    expect(b).toEqual({ count: 2, oldestHours: null, late: true });
    expect(backlogText(b)).toBe("2 photos waiting for review · age unavailable");
    expect(photoBacklog([{ uploaded_at: ago(2) }, { uploaded_at: "x" }], NOW).late).toBe(false);
  });
});

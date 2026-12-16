import { describe, expect, it } from "vitest";
import { applyError, missingLabels, stepData, stepOf, stepProblems } from "./clubApply";

// 0150 (16 Dec): the form's own checks mirror the database's constraints; the database checks again.
describe("club application form rules", () => {
  it("step 1: a new club needs a name (2–80) and at least one sport; a claim needs the club, not a name", () => {
    expect(stepProblems(1, { kind: "new_club", club_name: "X", sports: [] })).toEqual({ club_name: "2 to 80 characters", sports: "Choose at least one sport" });
    expect(stepProblems(1, { kind: "new_club", club_name: "Cedar Padel", sports: ["padel"] })).toEqual({});
    expect(stepProblems(1, { kind: "claim", target_club_slug: "", sports: ["padel"] })).toEqual({ target_club_slug: "Choose the club" });
  });
  it("step 2: address or town and a club phone for a new club; both map coordinates or neither, inside Lebanon; https website", () => {
    expect(Object.keys(stepProblems(2, { kind: "new_club" })).sort()).toEqual(["address", "phone"]);
    expect(stepProblems(2, { kind: "new_club", town_id: "t", phone: "+961 3 123 456" })).toEqual({});
    expect(stepProblems(2, { kind: "claim" })).toEqual({});
    expect(stepProblems(2, { kind: "new_club", address: "a", phone: "+961 3 123 456", lat: "34.2" }).lat).toMatch(/both/);
    expect(stepProblems(2, { kind: "new_club", address: "a", phone: "+961 3 123 456", lat: "48.8", lng: "2.3" })).toMatchObject({ lat: expect.any(String), lng: expect.any(String) });
    expect(stepProblems(2, { kind: "new_club", address: "a", phone: "abc" }).phone).toMatch(/phone number/);
    expect(stepProblems(2, { kind: "new_club", address: "a", phone: "+9613123456", website: "http://x.test" }).website).toMatch(/https/);
  });
  it("step 3: name, phone, relationship, one verification method and its details", () => {
    expect(Object.keys(stepProblems(3, {})).sort()).toEqual(["applicant_name", "applicant_phone", "evidence", "relationship", "verification_method"]);
    expect(stepProblems(3, { applicant_name: "Rami K", applicant_phone: "+961 3 999 000", relationship: "owner", verification_method: "official_page_code", evidence: "@club" })).toEqual({});
    expect(stepProblems(3, { applicant_name: "Rami K", applicant_phone: "+961 3 999 000", relationship: "boss", verification_method: "x", evidence: "e" })).toMatchObject({ relationship: "Choose one", verification_method: "Choose one" });
  });
  it("each step sends only its own fields (trimmed)", () => {
    const v = { kind: "new_club", club_name: " A ", sports: ["padel"], address: " street ", applicant_name: "R", evidence: " e " };
    expect(Object.keys(stepData(1, v))).toEqual(["kind", "target_club_slug", "country", "club_name", "sports", "description"]);
    expect(stepData(1, v).club_name).toBe("A");
    expect(stepData(2, v).address).toBe("street");
    expect(Object.keys(stepData(3, v))).toEqual(["applicant_name", "applicant_phone", "relationship", "verification_method", "evidence"]);
  });
  it("the database's missing items name the step to return to, in words", () => {
    expect([stepOf("sports"), stepOf("phone"), stepOf("map_point"), stepOf("evidence")]).toEqual([1, 2, 2, 3]);
    expect(missingLabels("address, phone, evidence")).toEqual(["Address or town", "Club phone", "Verification details"]);
    expect(missingLabels(null)).toEqual([]);
  });
  it("every refusal the database gives has words; anything else is a generic line, never the raw code", () => {
    for (const c of ["self_approval", "duplicate_club", "club_has_owner", "stale_revision", "application_already_open", "too_many_open_applications", "account_deletion_requested"])
      expect(applyError({ message: c })).not.toMatch(/went wrong/);
    expect(applyError({ message: "permission denied for function x" })).toBe("Something went wrong. Please try again.");
  });
});

describe("review 16 Dec: approval wording by relationship", () => {
  it("an authorised manager is never told they are the owner", async () => {
    const { statusText, APPROVED_AS_MANAGER, STATUS_TEXT } = await import("./clubApply");
    expect(statusText("approved", "authorized_manager")).toBe(APPROVED_AS_MANAGER);
    expect(statusText("approved", "authorized_manager")).not.toMatch(/You are the club's owner/);
    expect(statusText("approved", "owner")).toBe(STATUS_TEXT.approved);
    expect(statusText("approved", "co_owner")).toBe(STATUS_TEXT.approved);
    expect(statusText("submitted", "authorized_manager")).toBe(STATUS_TEXT.submitted);
  });
});

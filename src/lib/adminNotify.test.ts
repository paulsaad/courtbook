import { describe, expect, it, vi } from "vitest";
import { applicationEmail, notifyConfigured, notifyRecipient, sendDueApplicationEmails, type DueNotice } from "./adminNotify";

// 0150 (16 Dec, WS5): the email to MatchSlot and the sending run.
const n = (over: Partial<DueNotice> = {}): DueNotice => ({ id: "n1", lease: "L1", kind: "club_application_submitted", application_id: "a1",
  club_name: "Cedar Padel Arena", country: "LB", town: "Batroun", applicant_name: "Rami K", kind_of_application: "new_club",
  submitted_at: "2026-12-16T10:00:00Z", revision: 1, matches: 0, ...over });

describe("email to MatchSlot about a club application", () => {
  it("is configured only with a valid recipient, the sender and the site address; the recipient is never guessed", () => {
    const env = { ADMIN_NOTIFY_EMAIL: "paul@example.test", GMAIL_USER: "s@example.test", GMAIL_APP_PASSWORD: "x", SITE_URL: "https://staging.example.test" };
    expect(notifyConfigured(env)).toBe(true);
    expect(notifyConfigured({ ...env, ADMIN_NOTIFY_EMAIL: "" })).toBe(false);
    expect(notifyConfigured({ ...env, ADMIN_NOTIFY_EMAIL: "not an email" })).toBe(false);
    expect(notifyConfigured({ ...env, SITE_URL: undefined })).toBe(false);
    expect(notifyRecipient({})).toBeNull();
  });
  it("summarises and links to the signed-in dashboard; no verification details, no decision link", () => {
    const { subject, text } = applicationEmail(n({ matches: 2, revision: 2 }), "https://staging.example.test");
    expect(subject).toBe("New club application: Cedar Padel Arena (resubmitted)");
    expect(text).toContain("New club: Cedar Padel Arena (Batroun, LB)");
    expect(text).toContain("Applicant: Rami K");
    expect(text).toContain("Possible duplicates: 2");
    expect(text).toContain("https://staging.example.test/admin/applications/a1");
    expect(text).not.toMatch(/approve\?|decide\?|token=|evidence|registration/i);
    expect(text).toContain("cannot approve or reject");
  });
  it("a club name cannot inject header lines", () => {
    expect(applicationEmail(n({ club_name: "A\r\nBcc: x@y" }), "https://s").subject).not.toMatch(/[\r\n]/);
  });
  it("a sending run: each email sent is recorded sent; a failure is recorded with its code for a retry; one failure does not stop the others", async () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    const db = { rpc: (fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return Promise.resolve(fn === "claim_admin_notifications" ? { data: [n(), n({ id: "n2", lease: "L2", application_id: "a2" })], error: null } : { data: "sent", error: null }); } };
    const mail = vi.fn().mockRejectedValueOnce(Object.assign(new Error("x"), { code: "EAUTH" })).mockResolvedValueOnce(undefined);
    const r = await sendDueApplicationEmails(db, mail, { to: "paul@example.test", site: "https://s" });
    expect(r).toEqual({ claimed: 2, sent: 1, failed: 1 });
    expect(calls.filter(([f]) => f === "finish_admin_notification").map(([, a]) => [a?.p_id, a?.p_lease, a?.p_ok, a?.p_error])).toEqual([["n1", "L1", false, "EAUTH"], ["n2", "L2", true, undefined]]);
    expect(mail.mock.calls[1][0].to).toBe("paul@example.test");
  });
  it("out of time: the claimed email is handed back for a retry, not left leased and not sent", async () => {
    const calls: string[] = [];
    const db = { rpc: (fn: string, args?: Record<string, unknown>) => { calls.push(`${fn}:${args?.p_error ?? ""}`); return Promise.resolve(fn === "claim_admin_notifications" ? { data: [n()], error: null } : { data: null, error: null }); } };
    const mail = vi.fn();
    await sendDueApplicationEmails(db, mail, { to: "p@x.test", site: "https://s", until: Date.now() - 1 });
    expect(mail).not.toHaveBeenCalled();
    expect(calls).toContain("finish_admin_notification:run_out_of_time");
  });
  it("a claim failure is thrown to the caller (the scheduled run reports it)", async () => {
    const db = { rpc: () => Promise.resolve({ data: null, error: { code: "42501" } }) };
    await expect(sendDueApplicationEmails(db, vi.fn(), { to: "p@x.test", site: "https://s" })).rejects.toThrow("42501");
  });
});

// 0154 (Paul's acceptance, 17 Dec): the applicant's email for each decision
import { decisionEmail, sendDueDecisionEmails, senderConfigured, type DueDecision } from "./adminNotify";
describe("decision emails to applicants (0154)", () => {
  const d: DueDecision = { id: "n1", lease: "L", application_id: "app-1", decision: "approved", revision: 2, club_name: "Cedars Padel",
    club_slug: "cedars-padel", kind_of_application: "new_club", relationship: "owner", reason: null, applicant_name: "Rami", email: "rami@x.test" };
  it("approved, owner: a direct link to set the club up, owner wording", () => {
    const e = decisionEmail(d, "https://staging.matchslot.app");
    expect(e.subject).toBe("Approved on MatchSlot: Cedars Padel");
    expect(e.text).toContain("You are the club's owner on MatchSlot.");
    expect(e.text).toContain("Set up your club (sign-in required): https://staging.matchslot.app/staff/cedars-padel/setup");
    expect(e.text).toContain("until you publish it");
  });
  it("approved, authorised manager: manager wording; the owner publishes", () => {
    const e = decisionEmail({ ...d, relationship: "authorized_manager" }, "https://s.test");
    expect(e.text).toContain("The owner MatchSlot verified owns the club, and you are its manager.");
    expect(e.text).toContain("until its owner publishes it");
    expect(e.text).not.toContain("You are the club's owner");
  });
  it("changes requested and rejected: the reason, and where to act", () => {
    const c = decisionEmail({ ...d, decision: "changes_requested", reason: "Please correct the club's public phone number." }, "https://s.test");
    expect(c.text).toContain("Please correct the club's public phone number.");
    expect(c.text).toContain("https://s.test/for-clubs/apply?id=app-1");
    const r = decisionEmail({ ...d, decision: "rejected", reason: "This club is already on MatchSlot." }, "https://s.test");
    expect(r.subject).toBe("Your club application: Cedars Padel");
    expect(r.text).toContain("Reason: This club is already on MatchSlot.");
  });
  it("a club name cannot add header lines to the subject", () => {
    expect(decisionEmail({ ...d, club_name: "A\r\nBcc: x@y" }, "https://s.test").subject).toBe("Approved on MatchSlot: A Bcc: x@y");
  });
  it("needs the sender and the site address only (not ADMIN_NOTIFY_EMAIL)", () => {
    expect(senderConfigured({ GMAIL_USER: "a@b.c", GMAIL_APP_PASSWORD: "p", SITE_URL: "https://staging.matchslot.app" })).toBe(true);
    expect(senderConfigured({ GMAIL_USER: "a@b.c", SITE_URL: "https://staging.matchslot.app" })).toBe(false);
  });
  it("sends each claimed email once, records the outcome, and before 0154 sends nothing", async () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    const admin = { rpc: async (fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return fn === "claim_decision_emails" ? { data: [d], error: null } : { data: "sent", error: null }; } };
    const sent: { to: string }[] = [];
    const r = await sendDueDecisionEmails(admin, async (m) => { sent.push(m); }, { site: "https://s.test" });
    expect(r).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(sent[0].to).toBe("rami@x.test");
    expect(calls[1]).toEqual(["finish_admin_notification", { p_id: "n1", p_lease: "L", p_ok: true }]);
    const before = { rpc: async () => ({ data: null, error: { code: "PGRST202" } }) };
    expect(await sendDueDecisionEmails(before, async () => {}, { site: "https://s.test" })).toBeUndefined();
  });
});

describe("0160 coaching e-mails", async () => {
  const { coachEmail, sendDueCoachEmails } = await import("./adminNotify");
  const base = { id: "n1", lease: "l1", coach_application_id: "ca1", email: "coach@x.test" };
  it("MatchSlot's notice names the applicant and links the review; decisions say what was decided", () => {
    const s = coachEmail({ ...base, kind: "coach_application_submitted", email: null, snapshot: { applicant_name: "Rami\nK", sports: ["tennis"], town: "Tourza", revision: 2 } }, "https://m.test");
    expect(s.subject).toBe("New coach application: Rami K (resubmitted)");
    expect(s.text).toContain("https://m.test/admin/coach-applications?open=ca1");
    expect(coachEmail({ ...base, kind: "coach_application_decision", snapshot: { decision: "approved" } }, "https://m.test").text).toContain("/coach/workspace");
    expect(coachEmail({ ...base, kind: "coach_application_decision", snapshot: { decision: "changes_requested", reason: "Add hours" } }, "https://m.test").text).toContain("Add hours");
    expect(coachEmail({ ...base, kind: "coach_application_decision", snapshot: { decision: "rejected", reason: "No" } }, "https://m.test").subject).toBe("Your coach application on MatchSlot");
  });
  it("sends each to the right person; without MatchSlot's recipient its notice waits (failed, not sent)", async () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    const rows = [{ ...base, kind: "coach_application_submitted", email: null, snapshot: {} }, { ...base, id: "n2", kind: "coach_application_decision", snapshot: { decision: "approved" } }];
    const admin = { rpc: async (fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return fn === "claim_coach_emails" ? { data: rows, error: null } : { data: "sent", error: null }; } };
    const sent: string[] = [];
    const out = await sendDueCoachEmails(admin, async (m) => { sent.push(m.to); }, { to: null, site: "https://m.test" });
    expect(out).toEqual({ claimed: 2, sent: 1, failed: 1 });
    expect(sent).toEqual(["coach@x.test"]);
    expect(calls.find(([f, a]) => f === "finish_admin_notification" && a?.p_id === "n1")?.[1]).toMatchObject({ p_ok: false, p_error: "no_email" });
  });
  it("before 0160 (no claim function) nothing is sent", async () => {
    const admin = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "missing" } }) };
    expect(await sendDueCoachEmails(admin, async () => {}, { to: "a@b", site: "https://m.test" })).toBeUndefined();
  });
});

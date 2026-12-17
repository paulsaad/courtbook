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

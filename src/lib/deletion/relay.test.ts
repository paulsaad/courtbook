// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { isAppleRelay, relaySenderReady } = await import("./relay");

describe("Apple private relay addresses", () => {
  it.each([
    ["abc123@privaterelay.appleid.com", true], ["X.Y@PrivateRelay.AppleID.com", true], ["q9@private.icloud.com", true],
    [" spaced@private.icloud.com ", true], ["me@icloud.com", false], ["me@appleid.com", false], ["privaterelay.appleid.com", false],
    ["me@privaterelay.appleid.com.evil.test", false], ["me@evilprivaterelay.appleid.com", false], ["", false], [null, false],
  ])("%s → %s", (email, want) => { expect(isAppleRelay(email as string | null)).toBe(want); });
});

describe("a confirmed relay sender", () => {
  it("nothing configured: not ready", () => { expect(relaySenderReady("matchslot.contact@gmail.com", {})).toBe(false); });
  it("exact address, any case", () => {
    expect(relaySenderReady("MatchSlot.Contact@gmail.com", { APPLE_RELAY_SENDERS: "matchslot.contact@gmail.com" })).toBe(true);
  });
  it("another address of a registered public provider does not count", () => {
    expect(relaySenderReady("someone.else@gmail.com", { APPLE_RELAY_SENDERS: "matchslot.contact@gmail.com" })).toBe(false);
  });
  it("a domain entry covers that domain only", () => {
    const env = { APPLE_RELAY_SENDERS: " @matchslot.app , other@x.test" };
    expect(relaySenderReady("no-reply@matchslot.app", env)).toBe(true);
    expect(relaySenderReady("no-reply@evilmatchslot.app", env)).toBe(false);
    expect(relaySenderReady("no-reply@mail.matchslot.app", env)).toBe(false);
    expect(relaySenderReady("other@x.test", env)).toBe(true);
  });
  it("no sender: not ready", () => { expect(relaySenderReady(null, { APPLE_RELAY_SENDERS: "@matchslot.app" })).toBe(false); });
});

describe("which sender the code uses", async () => {
  const { codeMailConfig, codeMailSender } = await import("./codeMail");
  const gmail = { GMAIL_USER: "matchslot.contact@gmail.com", GMAIL_APP_PASSWORD: "x" };
  const domain = { MAIL_SMTP_HOST: "smtp.resend.com", MAIL_SMTP_USER: "resend", MAIL_SMTP_PASS: "k", MAIL_FROM: "no-reply@matchslot.app" };
  it("Gmail when no domain sender is set", () => { expect(codeMailSender(gmail)).toBe("matchslot.contact@gmail.com"); });
  it("the domain sender when fully set, preferred over Gmail", () => {
    expect(codeMailSender({ ...gmail, ...domain })).toBe("no-reply@matchslot.app");
    expect(codeMailConfig({ ...domain })).toMatchObject({ host: "smtp.resend.com", port: 465, secure: true });
    expect(codeMailConfig({ ...domain, MAIL_SMTP_PORT: "587" })).toMatchObject({ port: 587, secure: false });
  });
  it("a half-set domain sender is refused, never mixed with Gmail", () => {
    expect(codeMailConfig({ ...gmail, MAIL_SMTP_HOST: "smtp.resend.com" })).toBeNull();
    expect(codeMailConfig({ ...gmail, ...domain, MAIL_FROM: "not an address" })).toBeNull();
    expect(codeMailConfig({ ...domain, MAIL_SMTP_PORT: "abc" })).toBeNull();
  });
  it("nothing set: no sender", () => { expect(codeMailConfig({})).toBeNull(); });
  it("the relay check follows the chosen sender", () => {
    expect(relaySenderReady(codeMailSender({ ...gmail, ...domain }), { APPLE_RELAY_SENDERS: "@matchslot.app" })).toBe(true);
    expect(relaySenderReady(codeMailSender(gmail), { APPLE_RELAY_SENDERS: "@matchslot.app" })).toBe(false);
  });
});

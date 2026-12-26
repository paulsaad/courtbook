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

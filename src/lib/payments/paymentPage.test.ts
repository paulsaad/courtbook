// @vitest-environment node
// Aux proposal (8 Dec): the payment page contract shared with the app (mobile/lib/paymentPage.ts), every case the
// review asked for. The provider's real hosts are NOT known: "pay.provider.example" is a placeholder.
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { isAllowedPaymentPage, normaliseHosts } = await import("./paymentPage");
const { checkStart, ProviderAnswerInvalid } = await import("./guard");
const { pageHosts, paymentConfigProblem } = await import("./index");

const H = ["pay.provider.example"];
const ok = "https://pay.provider.example/s/123?x=1";
const refused: [string, string][] = [
  ["arbitrary https address", "https://example.com/pay"],
  ["lookalike host", "https://pay-provider.example/s"],
  ["lookalike suffix", "https://pay.provider.example.evil.com/s"],
  ["malicious subdomain", "https://evil.pay.provider.example/s"],
  ["embedded credentials", "https://user:pass@pay.provider.example/s"],
  ["credentials pointing elsewhere", "https://pay.provider.example@evil.com/s"],
  ["unexpected port", "https://pay.provider.example:8443/s"],
  ["percent-encoded host", "https://pay%2Eprovider.example/s"],
  ["unicode host (Cyrillic а)", "https://pаy.provider.example/s"],
  ["punycode host", "https://xn--py-7kc.provider.example/s"],
  ["trailing dot", "https://pay.provider.example./s"],
  ["IP address", "https://93.184.216.34/s"],
  ["backslash trick", "https:\\\\pay.provider.example\\s"],
  ["malformed", "https://"],
  ["not a URL", "pay.provider.example/s"],
  ["whitespace inside", "https://pay.provider.example/s\n/x"],
  ["http", "http://pay.provider.example/s"],
  ["app scheme", "matchslot://pay/return"],
  ["intent scheme", "intent://pay.provider.example#Intent;scheme=https;end"],
  ["javascript", "javascript:alert(1)"],
  ["data", "data:text/html,<script>1</script>"],
  ["too long", "https://pay.provider.example/" + "a".repeat(2100)],
];

describe("isAllowedPaymentPage (shared with the app)", () => {
  it("the provider's own host, plainly written, is accepted (any path and query; host case does not matter)", () => {
    expect(isAllowedPaymentPage(ok, H)).toBe(true);
    expect(isAllowedPaymentPage("https://PAY.Provider.example/s", H)).toBe(true);
    expect(isAllowedPaymentPage("https://pay.provider.example:443/s", H)).toBe(true);   // the default port, written out
  });
  it.each(refused)("refused: %s", (_why, url) => { expect(isAllowedPaymentPage(url, H)).toBe(false); });
  it("an empty or invalid allowlist accepts nothing (fail closed)", () => {
    expect(isAllowedPaymentPage(ok, [])).toBe(false);
    expect(isAllowedPaymentPage(ok, normaliseHosts(""))).toBe(false);
    expect(isAllowedPaymentPage(ok, normaliseHosts("*.provider.example"))).toBe(false);
    expect(isAllowedPaymentPage(ok, normaliseHosts("pаy.provider.example"))).toBe(false);   // a unicode entry is dropped
  });
  it("a redirect to another domain is that other domain's address: refused", () => {
    expect(isAllowedPaymentPage("https://evil.example/?next=https://pay.provider.example/s", H)).toBe(false);
  });
});

describe("the provider's start answer", () => {
  const start = (url: string, simulated: boolean, hosts: string[]) => checkStart({ kind: "redirect", url, session: "S-1" }, simulated, hosts);
  it("a real provider with no authorised hosts: every page refused (the attempt then stays unknown, never closed)", () => {
    expect(() => start(ok, false, [])).toThrow(ProviderAnswerInvalid);
  });
  it.each(refused.filter(([, u]) => u.length <= 2048))("a real provider's page refused: %s", (_why, url) => {
    expect(() => start(url, false, H)).toThrow(ProviderAnswerInvalid);
  });
  it("a real provider's own host passes", () => { expect(start(ok, false, H).kind).toBe("redirect"); });
});

describe("configuration", () => {
  it("hosts are read strictly: one bad entry is a configuration problem, never silently dropped", () => {
    expect(pageHosts({ PAYMENT_PAGE_HOSTS: "pay.provider.example, other.example" })).toEqual(["pay.provider.example", "other.example"]);
    expect(paymentConfigProblem({ PAYMENT_PAGE_HOSTS: "pay.provider.example,*.evil" })).toBe("page_hosts_invalid");
  });
  it("an unknown provider is refused before hosts matter; the real provider is not implemented today", () => {
    expect(paymentConfigProblem({ PAYMENT_PROVIDER: "other" })).toBe("provider_unknown");
    expect(paymentConfigProblem({ PAYMENT_PROVIDER: "whish" })).toBe("provider_not_implemented");
  });
});

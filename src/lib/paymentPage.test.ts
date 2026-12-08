import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
/**
 * WS1 (8 Dec): payment page addresses. Every unsafe shape is refused; only an exact authorised host over https passes.
 * The hosts here are placeholders (pay.provider.example), never a provider's real domain.
 */
import { isAllowedPaymentPage as ok, normaliseHosts } from "./paymentPage";

const HOSTS = ["pay.provider.example"];
const good = "https://pay.provider.example/checkout/abc123?session=s-1";

it("the exact authorised host over https, with any path and query, is allowed", () => {
  expect(ok(good, HOSTS)).toBe(true);
  expect(ok("https://PAY.Provider.EXAMPLE/x", HOSTS)).toBe(true);         // host case is not significant
  expect(ok("https://pay.provider.example:443/x", HOSTS)).toBe(true);     // 443 is the default port: normalised away
});

it.each([
  ["incorrect hostname", "https://other.example/checkout"],
  ["lookalike domain", "https://pay-provider.example/checkout"],
  ["lookalike: digit for letter", "https://pay.pr0vider.example/checkout"],
  ["malicious subdomain", "https://evil.pay.provider.example/checkout"],
  ["authorised host as a subdomain of another", "https://pay.provider.example.evil.com/checkout"],
  ["trailing dot", "https://pay.provider.example./checkout"],
  ["username and password", "https://user:pass@pay.provider.example/checkout"],
  ["username only", "https://pay.provider.example@evil.com/checkout"],
  ["unexpected port", "https://pay.provider.example:8443/checkout"],
  ["http instead of https", "http://pay.provider.example/checkout"],
  ["percent-encoded host", "https://pay.provider.%65xample/checkout"],
  ["unicode homograph (Cyrillic а)", "https://pаy.provider.example/checkout"],
  ["punycode homograph", "https://xn--py-8kc.provider.example/checkout"],
  ["IPv4 literal", "https://93.184.216.34/checkout"],
  ["IPv6 literal", "https://[2001:db8::1]/checkout"],
  ["app deep-link scheme", "matchslot://payment-return"],
  ["staging deep-link scheme", "matchslot-staging://pay/abc"],
  ["javascript scheme", "javascript:alert(1)"],
  ["data scheme", "data:text/html,<script>1</script>"],
  ["intent scheme (Android)", "intent://pay.provider.example#Intent;scheme=https;end"],
  ["scheme-relative", "//pay.provider.example/checkout"],
  ["malformed", "https://"],
  ["not a URL", "pay.provider.example/checkout"],
  ["whitespace inside", "https://pay.provider.example/check out"],
  ["leading space", " https://pay.provider.example/checkout"],
  ["control character", "https://pay.provider.example/\u0000checkout"],
  ["backslash trick", "https://evil.com\\@pay.provider.example/checkout"],
  ["too long", `https://pay.provider.example/${"a".repeat(2100)}`],
])("refused: %s", (_label, url) => {
  expect(ok(url, HOSTS)).toBe(false);
});

it("compromised or unexpected session response: non-strings and empty values are refused", () => {
  for (const v of [null, undefined, 42, {}, [], { url: good }, ""]) expect(ok(v, HOSTS)).toBe(false);
});

it("no authorised host configured: nothing is opened (fail closed), whatever the address", () => {
  expect(ok(good, [])).toBe(false);
  expect(ok(good, normaliseHosts(undefined))).toBe(false);
  expect(ok(good, normaliseHosts(""))).toBe(false);
});

it("the host list accepts only plain host names: a wildcard, scheme, port, path or unicode entry is dropped", () => {
  expect(normaliseHosts(" pay.provider.example , *.provider.example, https://x.example, x.example:443, x.example/p, pаy.example, localhost, 10.0.0.1, ok.example. ")).toEqual(["pay.provider.example"]);
});

// A2 (8 Dec): the website's provider contract around the shared rule
import { PROVIDER_PAGE_HOSTS, pageHostsFor, pageHostsForProvider, unauthorisedConfiguredHosts } from "./payments/pageHosts";
import { FakeGateway } from "./payments/testing/fakeGateway";
import { paymentConfigProblem } from "./payments/index";

describe("provider page-host contract (website)", () => {
  it("Whish's reviewed list is EMPTY until Whish documents its hosts: no Whish page can be opened", () => {
    expect(PROVIDER_PAGE_HOSTS.whish).toEqual([]);
    expect(pageHostsFor("whish", {})).toEqual([]);
    expect(ok("https://whish.money/pay/1", pageHostsFor("whish", {}))).toBe(false);
  });
  it("configuration cannot add a host (only narrow): a configured host the reviewed list lacks is refused and reported", () => {
    const env = { PAYMENT_PROVIDER: "whish", PAYMENT_PAGE_HOSTS: "pay.whish.example" };
    expect(pageHostsFor("whish", env)).toEqual([]);
    expect(unauthorisedConfiguredHosts("whish", env)).toEqual(["pay.whish.example"]);
    expect(paymentConfigProblem({ PAYMENT_PAGE_HOSTS: "gateway.example" })).toBe("page_hosts_not_authorised");
  });
  it("unknown providers have no hosts", () => {
    expect(pageHostsFor("stripe", {})).toEqual([]);
    expect(pageHostsFor("__proto__", {})).toEqual([]);
    expect(pageHostsFor("constructor", {})).toEqual([]);
  });
  it("the fake gateway's test host is honoured outside production only", () => {
    const g = new FakeGateway(() => 0, "whish");
    expect(pageHostsForProvider(g, { NODE_ENV: "test" })).toEqual(["gateway.example"]);
    expect(pageHostsForProvider(g, { NODE_ENV: "production" })).toEqual([]);
  });
});

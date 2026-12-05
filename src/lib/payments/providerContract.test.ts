import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import { FakeGateway } from "./testing/fakeGateway";
import { defineProviderContract, type ProviderDriver } from "./testing/providerContract";
import type { AttemptStatus, PaymentProvider } from "./provider";
import { PaymentStartRefused } from "./provider";

/**
 * The adapter kit run against the fake gateway (it must pass), and against four deliberately wrong adapters built on
 * it (each must FAIL the one check that catches its fault). When a real adapter exists, it gets its own file:
 * defineProviderContract("whish sandbox", () => ({ provider: whishProvider, driver: whishSandboxDriver })).
 */
function fakeSetup(wrap: (g: FakeGateway) => PaymentProvider = (g) => g) {
  return () => {
    let now = Date.now();
    const g = new FakeGateway(() => now);
    const driver: ProviderDriver = {
      pay: async (id, opts) => { g.pay(id, opts); },
      decline: async (id) => g.decline(id),
      expire: async () => { now += (g.pageMinutes + 1) * 60_000; },
      refuseNextStart: () => { g.nextStart.push("refused"); },
      loseNextStartAnswer: () => { g.nextStart.push("timeout_after_create"); },
      setStatusDown: (down) => { g.statusDown = down; },
      settleList: async () => {},
      callback: (id, claims) => new Request("https://staging.matchslot.app/api/pay/callback", { method: "POST", body: JSON.stringify({ reference: id, ...claims }) }),
    };
    return { provider: wrap(g), driver };
  };
}

defineProviderContract("fake gateway", fakeSetup());

// Negative controls: each adapter mistake the engine cannot survive, caught by exactly the check named.
const proxy = (g: FakeGateway, over: Partial<PaymentProvider>): PaymentProvider =>
  ({ name: g.name, start: g.start.bind(g), verify: g.verify.bind(g), refund: g.refund.bind(g), startAttempt: g.startAttempt.bind(g),
     attemptStatus: g.attemptStatus.bind(g), callbackAttemptId: g.callbackAttemptId.bind(g), listCharges: g.listCharges.bind(g), ...over });

defineProviderContract("control: silence read as failure", fakeSetup((g) => proxy(g, {
  attemptStatus: async (id) => { const s = await g.attemptStatus(id); return (s.state === "unknown" ? { state: "failed" } : s) as AttemptStatus; },
})), ["P2"]);

defineProviderContract("control: a lost start answer reported as a refusal", fakeSetup((g) => proxy(g, {
  startAttempt: async (input) => { try { return await g.startAttempt(input); } catch { throw new PaymentStartRefused("network"); } },
})), ["P7"]);

defineProviderContract("control: a status outage reported as failed", fakeSetup((g) => proxy(g, {
  attemptStatus: async (id) => { try { return await g.attemptStatus(id); } catch { return { state: "failed" }; } },
})), ["P8"]);

defineProviderContract("control: amount corrected to what was asked", fakeSetup((g) => proxy(g, {
  attemptStatus: async (id) => { const s = await g.attemptStatus(id); return s.state === "succeeded" ? { state: "succeeded", evidence: { ...s.evidence, amount: 1, currency: "USD" } } : s; },
})), ["P4b"]);

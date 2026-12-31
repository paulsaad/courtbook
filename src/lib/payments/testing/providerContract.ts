import { describe, expect, it } from "vitest";
import { PaymentStartRefused, type PaymentProvider, type StartAttemptInput } from "../provider";

/**
 * The provider adapter test kit (M13 readiness, 5 Dec). What the payment engine RELIES ON from any real adapter
 * (src/lib/payments/provider.ts), written once, run against the fake gateway today and against the Whish (or any other)
 * adapter in its sandbox when one exists. An adapter is not merged until this passes against the provider's sandbox.
 *
 * The driver is the test's hands at the provider: paying a page, declining it, letting it expire, breaking the next
 * start, taking the status API down. For a sandbox these are the provider's test wallets and test controls; a step the
 * sandbox cannot do is declared `null` and its checks are reported as skipped, never silently passed.
 */
export type ProviderDriver = {
  pay: (attemptId: string, opts?: { amount?: number; currency?: string }) => Promise<void>;
  decline: ((attemptId: string) => Promise<void>) | null;
  expire: ((attemptId: string) => Promise<void>) | null;
  /** The next start is refused by the provider, which creates nothing. */
  refuseNextStart: (() => void) | null;
  /** The next start creates the page, but the answer is lost (timeout). */
  loseNextStartAnswer: (() => void) | null;
  setStatusDown: ((down: boolean) => void) | null;
  /** Waits until charges already taken appear in the provider's own list. */
  settleList: () => Promise<void>;
  /** A callback request as the provider would send it, about this attempt, with this (untrusted) body. */
  callback: ((attemptId: string, claims: Record<string, unknown>) => Request) | null;
};

export type ContractSetup = () => Promise<{ provider: PaymentProvider; driver: ProviderDriver }> | { provider: PaymentProvider; driver: ProviderDriver };

let seq = 0;
export function attemptInput(amountUsd = 1): StartAttemptInput {
  const attemptId = `00000000-0000-4000-8000-${String(Date.now() % 1e6).padStart(6, "0")}${String(++seq).padStart(6, "0")}`;
  return { attemptId, amountUsd, currency: "USD", description: "MatchSlot booking fee (contract test)",
           returnUrl: "https://staging.matchslot.app/pay/return", callbackUrl: "https://staging.matchslot.app/api/pay/callback" };
}

/** `expectBroken`: check ids this adapter is KNOWN to break (negative controls only; each must then fail). */
export function defineProviderContract(name: string, setup: ContractSetup, expectBroken: string[] = []) {
  const check = (title: string, fn: () => Promise<void>) => (expectBroken.includes(title.split(" ")[0]) ? it.fails : it)(title, fn);

  describe(`payment provider contract: ${name}`, () => {
    check("P1 a start returns a hosted page on https and its own session reference", async () => {
      const { provider } = await setup();
      const r = await provider.startAttempt(attemptInput());
      expect(r.kind).toBe("redirect");
      if (r.kind !== "redirect") return;
      expect(new URL(r.url).protocol).toBe("https:");
      expect(r.session.length).toBeGreaterThan(0);
    });

    check("P2 a reference the provider never saw is 'unknown', never 'failed' (the engine waits, money is never inferred from silence)", async () => {
      const { provider } = await setup();
      expect((await provider.attemptStatus(attemptInput().attemptId)).state).toBe("unknown");
    });

    check("P3 a created, unpaid page is 'pending'", async () => {
      const { provider } = await setup();
      const a = attemptInput();
      await provider.startAttempt(a);
      expect((await provider.attemptStatus(a.attemptId)).state).toBe("pending");
    });

    check("P4 paid: 'succeeded' with the provider's own charge id, the exact amount and the currency actually taken", async () => {
      const { provider, driver } = await setup();
      const a = attemptInput(1);
      await provider.startAttempt(a);
      await driver.pay(a.attemptId);
      const s = await provider.attemptStatus(a.attemptId);
      expect(s.state).toBe("succeeded");
      if (s.state !== "succeeded") return;
      expect(s.evidence.providerRef).toMatch(/\S/);
      expect(s.evidence.amount).toBe(1);
      expect(s.evidence.currency).toBe("USD");
    });

    check("P4b a different amount or currency is REPORTED as taken, never corrected to what was asked", async () => {
      const { provider, driver } = await setup();
      const a = attemptInput(1);
      await provider.startAttempt(a);
      await driver.pay(a.attemptId, { amount: 2, currency: "LBP" });
      const s = await provider.attemptStatus(a.attemptId);
      if (s.state !== "succeeded") throw new Error(`expected succeeded, got ${s.state}`);
      expect([s.evidence.amount, s.evidence.currency]).toEqual([2, "LBP"]);
    });

    check("P5 declined: 'failed'; expired: 'expired' or 'failed'; neither is 'succeeded'", async () => {
      const { provider, driver } = await setup();
      if (driver.decline) {
        const a = attemptInput(); await provider.startAttempt(a); await driver.decline(a.attemptId);
        expect((await provider.attemptStatus(a.attemptId)).state).toBe("failed");
      }
      if (driver.expire) {
        const b = attemptInput(); await provider.startAttempt(b); await driver.expire(b.attemptId);
        expect(["expired", "failed"]).toContain((await provider.attemptStatus(b.attemptId)).state);
      }
      if (!driver.decline && !driver.expire) throw new Error("the sandbox can neither decline nor expire: P5 not proven");
    });

    check("P6 a DEFINITE refusal throws PaymentStartRefused, and nothing payable exists afterwards", async () => {
      const { provider, driver } = await setup();
      if (!driver.refuseNextStart) throw new Error("the sandbox cannot refuse a start: P6 not proven");
      const a = attemptInput();
      driver.refuseNextStart();
      await expect(provider.startAttempt(a)).rejects.toBeInstanceOf(PaymentStartRefused);
      expect(["unknown", "failed"]).toContain((await provider.attemptStatus(a.attemptId)).state);
    });

    check("P7 a LOST answer (the page may exist) is never PaymentStartRefused; the status then finds the page", async () => {
      const { provider, driver } = await setup();
      if (!driver.loseNextStartAnswer) throw new Error("the sandbox cannot lose a start answer: P7 not proven");
      const a = attemptInput();
      driver.loseNextStartAnswer();
      const err = await provider.startAttempt(a).then(() => null, (e: unknown) => e);
      expect(err).not.toBeNull();
      expect(err).not.toBeInstanceOf(PaymentStartRefused);
      expect(["pending", "unknown"]).toContain((await provider.attemptStatus(a.attemptId)).state);
    });

    check("P8 a status outage THROWS; it is never reported as a failed or expired payment", async () => {
      const { provider, driver } = await setup();
      if (!driver.setStatusDown) throw new Error("the sandbox cannot simulate a status outage: P8 not proven");
      const a = attemptInput(); await provider.startAttempt(a); await driver.pay(a.attemptId);
      driver.setStatusDown(true);
      await expect(provider.attemptStatus(a.attemptId)).rejects.toBeTruthy();
      driver.setStatusDown(false);
      expect((await provider.attemptStatus(a.attemptId)).state).toBe("succeeded");
    });

    check("P9 a callback yields ONLY which attempt it is about; what it claims about money changes nothing", async () => {
      const { provider, driver } = await setup();
      if (!provider.callbackAttemptId) return;   // a provider that sends no callbacks relies on the sweep alone
      if (!driver.callback) throw new Error("the adapter reads callbacks but the driver cannot make one: P9 not proven");
      const a = attemptInput(); await provider.startAttempt(a);
      const id = await provider.callbackAttemptId(driver.callback(a.attemptId, { status: "paid", amount: 1, currency: "USD" }));
      expect(id).toBe(a.attemptId);
      expect((await provider.attemptStatus(a.attemptId)).state).toBe("pending");   // the forged "paid" is ignored
    });

    check("P10 the charge list has every charge taken in [since, until), with our reference, amount and currency as taken", async () => {
      const { provider, driver } = await setup();
      if (!provider.listCharges) throw new Error("no charge list: real money needs one or a specific approval (coverage gate)");
      const since = new Date(Date.now() - 60_000);
      const a = attemptInput(1); await provider.startAttempt(a); await driver.pay(a.attemptId);
      await driver.settleList();
      const list = await provider.listCharges(since, new Date(Date.now() + 60_000));
      const mine = list.filter((c) => c.externalRef === a.attemptId);
      expect(mine).toHaveLength(1);
      expect([mine[0].amount, mine[0].currency]).toEqual([1, "USD"]);
      expect(mine[0].providerRef).toMatch(/\S/);
      expect(await provider.listCharges(new Date(Date.now() + 60_000), new Date(Date.now() + 120_000))).toEqual([]);   // half-open, nothing from the future
    });

    check("P11 refund() never throws: it answers ok, or not ok with a reason (manual refunds are recorded by hand)", async () => {
      const { provider } = await setup();
      const r = await provider.refund("unknown-charge", 1);
      expect(typeof r.ok).toBe("boolean");
      if (!r.ok) expect(r.reason).toMatch(/\S/);
    });
  });
}

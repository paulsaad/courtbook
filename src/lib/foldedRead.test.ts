// 0.8.0 plan §2.3 R3 / §2.4 item 4: unread-count reads are folded, single-flight, and retried once after 5 s.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { foldedReader } from "./foldedRead";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function reader(results: boolean[] = [], ms = 100) {
  let calls = 0, inflight = 0, max = 0;
  const r = foldedReader(async () => {
    calls++; inflight++; max = Math.max(max, inflight);
    await new Promise((res) => setTimeout(res, ms));
    inflight--;
    return results.length ? results.shift()! : true;
  }, { visible: () => visible });
  let visible = true;
  return { r, calls: () => calls, max: () => max, setVisible: (v: boolean) => { visible = v; } };
}

describe("folded count reads", () => {
  it("a burst of 10 triggers gives at most 2 reads, never two at once", async () => {
    const x = reader();
    for (let i = 0; i < 10; i++) x.r.trigger();
    await tick(1000);
    expect(x.calls()).toBe(2);
    expect(x.max()).toBe(1);
  });
  it("triggers after a read has finished each give one read", async () => {
    const x = reader();
    x.r.trigger(); await tick(200);
    x.r.trigger(); await tick(200);
    expect(x.calls()).toBe(2);
  });
  it("a failed read is retried once after 5 s; if the retry fails too, nothing more until the next trigger (the poll)", async () => {
    const x = reader([false, false, false, false]);
    x.r.trigger();
    await tick(100);
    expect(x.calls()).toBe(1);
    await tick(4999); expect(x.calls()).toBe(1);
    await tick(1);    expect(x.calls()).toBe(2);
    await tick(600_000); expect(x.calls()).toBe(2);   // no loop: the caller's 30 s poll is the only repeat
    x.r.trigger(); await tick(100);                    // the poll's next tick: a fresh read, and again one retry
    await tick(5100);
    expect(x.calls()).toBe(4);
  });
  it("the retry timer is replaced, never stacked: two failures from two triggers give one pending retry", async () => {
    const x = reader([false, false, true]);
    x.r.trigger(); await tick(100);
    x.r.trigger(); await tick(100);   // a trigger cancels the waiting retry and reads now (fails again: one new retry)
    await tick(5100);
    expect(x.calls()).toBe(3);
    await tick(60_000);
    expect(x.calls()).toBe(3);
  });
  it("no retry while the page is hidden", async () => {
    const x = reader([false]);
    x.r.trigger(); await tick(100);
    x.setVisible(false);
    await tick(60_000);
    expect(x.calls()).toBe(1);
  });
  it("stop() ends everything", async () => {
    const x = reader([false]);
    x.r.trigger(); await tick(100);
    x.r.stop();
    x.r.trigger();
    await tick(60_000);
    expect(x.calls()).toBe(1);
  });
});

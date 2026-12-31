/**
 * Account switching (overnight review, 5 Dec): SessionProvider empties the cache when the person changes. Three writes
 * happened after an await into keys that are not per account (age, community rules, levels): an answer for account A
 * arriving after B signed in would have put A's state into B's cache, fresh, so B's screens would not refetch it
 * (B shown as age-confirmed, rules accepted, or with A's level). Each test fails without the generation check.
 */
let mockResolve: ((v: { error: null }) => void) | null = null;
jest.mock("../lib/supabase", () => ({
  supabase: { rpc: jest.fn(() => new Promise((r) => { mockResolve = r; })), from: jest.fn(),
    auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } },
}));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import React from "react";
import { ageKey, useConfirmAge } from "../lib/age";
import { nextCacheGeneration } from "../lib/cacheGeneration";
import { gameKeys } from "../lib/games";
import { useSaveLevel } from "../lib/myProfile";
import { rulesKey, useAcceptRules } from "../lib/safety";

/** What SessionProvider does when B signs in after A. */
function switchAccount(qc: QueryClient) { qc.clear(); nextCacheGeneration(); }

async function setup<T>(hook: () => T) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const h = await renderHook(hook, { wrapper });
  return { qc, h };
}

for (const switched of [false, true]) {
  const when = switched ? "after a switch: dropped" : "same account: written";
  it(`age confirmation answered ${when}`, async () => {
    const { qc, h } = await setup(() => useConfirmAge());
    let p!: Promise<string | null>;
    await act(async () => { p = h.result.current(); });
    if (switched) switchAccount(qc);
    await act(async () => { mockResolve!({ error: null }); await p; });
    expect(qc.getQueryData(ageKey)).toBe(switched ? undefined : "confirmed");
  });

  it(`community rules accepted ${when}`, async () => {
    const { qc, h } = await setup(() => useAcceptRules());
    let p!: Promise<unknown>;
    await act(async () => { p = h.result.current(); });
    if (switched) switchAccount(qc);
    await act(async () => { mockResolve!({ error: null }); await p; });
    expect(qc.getQueryData(rulesKey)).toBe(switched ? undefined : true);
  });

  it(`a sport level saved ${when}`, async () => {
    const { qc, h } = await setup(() => useSaveLevel());
    let p!: Promise<unknown>;
    await act(async () => { p = h.result.current.mutateAsync({ sport: "padel", level: 7 }); });
    if (switched) switchAccount(qc);
    await act(async () => { mockResolve!({ error: null }); await p; });
    expect(qc.getQueryData(gameKeys.myLevels)).toEqual(switched ? undefined : { padel: 7 });
  });
}

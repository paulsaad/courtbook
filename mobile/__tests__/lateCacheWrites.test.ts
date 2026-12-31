jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("../lib/accountClosing", () => ({ signOutIfClosed: jest.fn() }));
/**
 * 5 Dec review: an old answer must not modify another account's cached data. On every change of signed-in person,
 * SessionProvider clears the query cache and bumps the cache generation (lib/session.tsx). A read in flight for A that
 * answers after B signed in lands nowhere; writes after an await check the generation (lib/myProfile.ts, lib/age.ts).
 */
import { QueryClient } from "@tanstack/react-query";
import { cacheOwnerChanged } from "../lib/session";
import { cacheGeneration, nextCacheGeneration } from "../lib/cacheGeneration";

it("A's read answering after the switch does not appear in B's cache", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let answer!: (v: string) => void;
  const read = qc.fetchQuery({ queryKey: ["my-agenda"], queryFn: () => new Promise<string>((r) => { answer = r; }) });
  qc.clear(); nextCacheGeneration();                       // B signs in
  answer("A's bookings");
  await read.catch(() => undefined);
  expect(qc.getQueryData(["my-agenda"])).toBeUndefined();
});

it("every change of person bumps the generation, including sign-out and the same account signing in again", () => {
  expect(cacheOwnerChanged("A", "B")).toBe(true);
  expect(cacheOwnerChanged("A", null)).toBe(true);
  expect(cacheOwnerChanged(null, "A")).toBe(true);
  expect(cacheOwnerChanged("A", "A")).toBe(false);          // a token refresh: same session owner, nothing cleared
  expect(cacheOwnerChanged(undefined, "A")).toBe(false);    // the first answer at start-up
  const g = cacheGeneration();
  nextCacheGeneration();
  expect(cacheGeneration()).toBe(g + 1);
});

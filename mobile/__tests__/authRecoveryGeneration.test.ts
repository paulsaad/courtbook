/**
 * Account-switch privacy (5 Dec review): an authentication failure that arrives late, from an EARLIER session, must not
 * sign out the session that is current now. Covered: A to B, A out and back in, A to B to A, an old failure arriving
 * after a new session started, the account changing while the current session is being checked.
 */
jest.mock("../lib/supabase", () => ({ supabase: { auth: { signOut: jest.fn(async () => ({ error: null })), getUser: jest.fn() } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
import { router } from "expo-router";
import { supabase } from "../lib/supabase";
import { checkCurrentSession, recoverFromAuthFailure } from "../lib/authRecovery";
import { cacheGeneration, nextCacheGeneration } from "../lib/cacheGeneration";

const signOut = supabase.auth.signOut as jest.Mock;
beforeEach(() => { jest.useFakeTimers(); signOut.mockClear(); (router.push as jest.Mock).mockClear(); });
afterEach(() => { jest.runOnlyPendingTimers(); jest.useRealTimers(); });   // the 3 s burst window ends between tests
const settle = async () => { jest.advanceTimersByTime(3500); await Promise.resolve(); };

it("A's request started, then B signed in: A's late failure is ignored at once (no check, no sign-out)", async () => {
  const startedForA = cacheGeneration();
  nextCacheGeneration();                                   // B signed in (SessionProvider clears the cache and bumps)
  const check = jest.fn(async () => "dead" as const);
  await recoverFromAuthFailure(startedForA, check);
  expect(check).not.toHaveBeenCalled();
  expect(signOut).not.toHaveBeenCalled();
  await settle();
});

it("A signed out and back in while A's old request was pending: the old failure does not end the new session", async () => {
  const started = cacheGeneration();
  nextCacheGeneration(); nextCacheGeneration();            // out, then in again (same account, new session)
  await recoverFromAuthFailure(started, async () => "dead");
  expect(signOut).not.toHaveBeenCalled();
  await settle();
});

it("A to B to A: a failure from the first A session is still the old session's", async () => {
  const started = cacheGeneration();
  nextCacheGeneration(); nextCacheGeneration();
  await recoverFromAuthFailure(started, async () => "dead");
  expect(signOut).not.toHaveBeenCalled();
  await settle();
});

it("a failure with no known start (e.g. from the query cache): the CURRENT session is checked; valid → nothing", async () => {
  await recoverFromAuthFailure(undefined, async () => "valid");
  expect(signOut).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
  await settle();
});

it("the current session is refused by the server: signed out on this phone and sign-in opened, as before", async () => {
  await recoverFromAuthFailure(undefined, async () => "dead");
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(router.push).toHaveBeenCalledTimes(1);
  await settle();
});

it("no answer from the check (offline): nothing decided; a later failure can still recover", async () => {
  await recoverFromAuthFailure(undefined, async () => "unknown");
  expect(signOut).not.toHaveBeenCalled();
  await settle();
  await recoverFromAuthFailure(undefined, async () => "dead");
  expect(signOut).toHaveBeenCalledTimes(1);
  await settle();
});

it("the account changes while the check runs: the old failure decides nothing", async () => {
  let answer!: (v: "dead") => void;
  const pending = recoverFromAuthFailure(undefined, () => new Promise((r) => { answer = r; }));
  nextCacheGeneration();                                   // B signs in meanwhile
  answer("dead");
  await pending;
  expect(signOut).not.toHaveBeenCalled();
  await settle();
});

describe("checkCurrentSession", () => {
  it("valid with a user; dead when refused; unknown when there is no answer", async () => {
    await expect(checkCurrentSession(async () => ({ data: { user: { id: "a" } }, error: null }))).resolves.toBe("valid");
    await expect(checkCurrentSession(async () => ({ data: { user: null }, error: { message: "session_not_found", status: 403 } }))).resolves.toBe("dead");
    await expect(checkCurrentSession(async () => ({ data: null, error: { message: "Network request failed" } }))).resolves.toBe("unknown");
    await expect(checkCurrentSession(async () => { throw new TypeError("Network request failed"); })).resolves.toBe("unknown");
  });
});

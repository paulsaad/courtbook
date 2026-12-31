/**
 * Session ended (revoked elsewhere, account closed) during a block, unblock, report, feedback, rules acceptance or
 * favourite change (native audit, 5 Dec, follow-up to #247): nothing was saved, and the shared recovery runs (sign out
 * on this phone, sign in over the same screen), as every read does. Before, these only showed "Sign in again" with no
 * way to do so while the phone still showed the old session. Refusals and network failures never sign out.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
const mockRecover = jest.fn(async () => {});
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: () => mockRecover() }));
import { QueryClient } from "@tanstack/react-query";
import { blockPlayer, reportContent, sendFeedback, unblockPlayer } from "../lib/safety";
import { createFavouriteSync, favouriteKeys } from "../lib/favourites";

const expired = { message: "JWT expired", status: 401 };
const refusal = { message: "already_reported", code: "P0001" };
const offline = { message: "TypeError: Network request failed", code: "" };
const answer = (error: unknown) => jest.fn(async () => ({ data: null, error }));

beforeEach(() => mockRecover.mockClear());

const writes: [string, (rpc: ReturnType<typeof answer>) => Promise<unknown>][] = [
  ["report", (rpc) => reportContent("message", "m1", "spam", "", rpc)],
  ["block", (rpc) => blockPlayer("p1", rpc)],
  ["unblock", (rpc) => unblockPlayer("p1", rpc)],
  ["feedback", (rpc) => sendFeedback("app_problem", "it broke", "ctx", rpc)],
];

it.each(writes)("%s: an ended session returns the failure and starts the recovery once", async (_n, run) => {
  const f = await run(answer(expired));
  expect(f).toMatchObject({ kind: "auth" });
  expect(mockRecover).toHaveBeenCalledTimes(1);
});

it.each(writes)("%s: a refusal or a lost connection never signs out", async (_n, run) => {
  await run(answer(refusal));
  await run(answer(offline));
  expect(mockRecover).not.toHaveBeenCalled();
});

it("favourite: an ended session puts the heart back, returns the failure and starts the recovery; offline does not", async () => {
  const qc = new QueryClient();
  qc.setQueryData(favouriteKeys.mine("me"), []);
  const fail = (e: unknown) => jest.fn(async () => { throw e; });
  let sync = createFavouriteSync({ qc, userId: "me", currentUserId: () => "me", available: true, save: fail(expired) });
  const r = await sync.toggle("c1", true);
  expect(r).toMatchObject({ ok: false, failure: { kind: "auth" } });
  expect(qc.getQueryData(favouriteKeys.mine("me"))).toEqual([]);
  expect(mockRecover).toHaveBeenCalledTimes(1);
  sync.dispose();
  mockRecover.mockClear();
  sync = createFavouriteSync({ qc, userId: "me", currentUserId: () => "me", available: true, save: fail(offline) });
  await sync.toggle("c1", true);
  expect(mockRecover).not.toHaveBeenCalled();
});

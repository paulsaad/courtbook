/**
 * Expired or revoked session (native audit, 5 Dec): the app's one QueryClient must hand every read or write refused for
 * authentication to recoverFromAuthFailure (sign out on this phone, then sign-in over the same screen). Without that
 * hook an expired session would leave every screen failing with no way back except a restart. Other failures
 * (network, refusals) must not sign the person out. query.test.ts covers only the retry rule.
 */
const mockRecover = jest.fn(async () => {});
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: () => mockRecover() }));
jest.mock("../lib/connectivityLive", () => ({ connectivity: {} }));
import { makeQueryClient } from "../lib/query";

const fail = (e: unknown) => async () => { throw e; };
const expired = { message: "JWT expired", status: 401 };

beforeEach(() => mockRecover.mockClear());

it("a read refused for authentication starts the recovery, once, without retrying", async () => {
  const qc = makeQueryClient();
  const qfn = jest.fn(fail(expired));
  await expect(qc.fetchQuery({ queryKey: ["x"], queryFn: qfn })).rejects.toBeTruthy();
  expect(mockRecover).toHaveBeenCalledTimes(1);
  expect(qfn).toHaveBeenCalledTimes(1);   // a dead session is never retried
});

it("a write refused for authentication starts the recovery too", async () => {
  const qc = makeQueryClient();
  const m = qc.getMutationCache().build(qc, { mutationFn: fail({ status: 401, message: "unauthorized" }) });
  await expect(m.execute(undefined)).rejects.toBeTruthy();
  expect(mockRecover).toHaveBeenCalledTimes(1);
});

it.each([
  ["a refusal", { message: "slot_taken", code: "P0001" }],
  ["an unknown server error", { message: "boom", status: 500 }],
])("%s does not sign the person out", async (_label, error) => {
  const qc = makeQueryClient();
  await expect(qc.fetchQuery({ queryKey: ["y"], queryFn: fail(error), retry: false })).rejects.toBeTruthy();
  const m = qc.getMutationCache().build(qc, { mutationFn: fail(error) });
  await expect(m.execute(undefined)).rejects.toBeTruthy();
  expect(mockRecover).not.toHaveBeenCalled();
});

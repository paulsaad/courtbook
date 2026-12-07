// As in a development build (no installed identifier): the app may then use only a LOCAL payment server (feePayment.ts
// paymentConfig), here this process's stand-in website. jest-expo's own mock would say "mock", an unknown app (off).
jest.mock("expo-application", () => ({ ...jest.requireActual("expo-application"), applicationId: null }));
// jest-expo's global fetch is a stub that answers nothing. The app's payment request (lib/payments.ts) and the
// website's database clients (bearer.ts, admin.ts) use the global fetch, so here it is the journeys' real HTTP client
// (127.0.0.1 only through node:http; the local test API and this process's stand-in website).
// eslint-disable-next-line @typescript-eslint/no-require-imports
(globalThis as { fetch: typeof fetch }).fetch = require("../journeys/localSupabase").realFetch;
// The phone's secure storage for the app's own PayController (lib/payments.ts): in memory for this process. (jest-expo's
// mock saves nothing, and the controller then rightly sends nothing: "not-saved".)
jest.mock("expo-secure-store", () => {
  const m = new Map<string, string>();
  return {
    getItemAsync: async (k: string) => m.get(k) ?? null, setItemAsync: async (k: string, v: string) => { m.set(k, v); },
    deleteItemAsync: async (k: string) => { m.delete(k); }, isAvailableAsync: async () => true,
    AFTER_FIRST_UNLOCK: 0, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 3,
  };
});
// jest-expo's expo-crypto mock returns no UUID, so the app's own request key would be empty and (rightly) never sent.
jest.mock("expo-crypto", () => ({ ...jest.requireActual("expo-crypto"), randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));

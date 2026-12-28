import { vi } from "vitest";

// 28 Dec (closed reads): routes that act with the server key also check the database that the account is open
// (src/lib/supabase/accountOpen.ts). Route tests that are not about it see an open account; the tests about it
// (accountOpen.test.ts, closedAccountRoutes.test.ts) set "blocked" / "unknown" or use the real function.
vi.mock("@/lib/supabase/accountOpen", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/supabase/accountOpen")>();
  return { ...real, accountOpen: vi.fn(async () => "open" as const) };
});

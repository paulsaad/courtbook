import { vi } from "vitest";

// 28 Dec (closed reads): routes that act with the server key also check the database that the account is open
// (src/lib/supabase/accountOpen.ts). Route tests that are not about it see an open account; the tests about it
// (accountOpen.test.ts, closedAccountRoutes.test.ts) set "blocked" / "unknown" or use the real function.
// No importOriginal: the real module imports "server-only", which a test without that mock cannot load. Only
// accountOpen is used by routes; closedAccounts.test.ts reads the real module with vi.importActual.
vi.mock("@/lib/supabase/accountOpen", () => ({
  accountOpen: vi.fn(async () => "open" as const),
  // as the real one (closedAccounts.test.ts checks it)
  accountRefusal: (s: "blocked" | "unknown") => (s === "blocked" ? { error: "account_closed", status: 403 } : { error: "account_check_failed", status: 503 }),
}));

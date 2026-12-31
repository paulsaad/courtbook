import { NOW } from "../fixtures";
jest.mock("expo-router", () => ({ router: { push() {}, back() {} }, Stack: { Screen: () => null } }));
// the "Delete my account now…" steps (DeleteAccount, nowOnly) read the account's state with its own token: a signed-in
// preview account whose deletion is requested, so the button shows as on the phone
jest.mock("../../../lib/supabase", () => {
  const answer = (v: unknown) => Object.assign(Promise.resolve(v), { setHeader: () => Promise.resolve(v) });
  return { supabase: { rpc: (fn: string) => answer({ data: fn === "my_account_deletion" ? { status: "requested", requested_at: "2026-12-28T10:00:00Z" } : null, error: null }),
    from: () => ({ select: () => ({}) }), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), getSession: async () => ({ data: { session: { access_token: "t", user: { id: "me" } } }, error: null }),
      // the closed state signs this account out on the phone; the preview shows the screen just before that, without it
      signOut: () => new Promise(() => {}), admin: { signOut: async () => ({ error: null }) }, getUser: async () => ({ data: { user: { id: "me", identities: [] } }, error: null }) } } };
});
jest.mock("../../../lib/session", () => ({ ...jest.requireActual("../../../lib/session"), useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "me@example.com" } } }) }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en", which = process.env.UX_WHICH ?? "requested";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("deletiongate", async () => {
  const { PendingDeletion } = require("../../../components/DeletionGate");
  const view = which === "requested" ? { kind: "requested", requestedAt: "2026-12-28T10:00:00Z" } : which === "held" ? { kind: "closed", status: "held" } : which === "unknown" || which === "checking" ? { kind: "unknown" } : { kind: "closed", status: "closing" };
  await snapshot(`deletiongate-${which}-${tag}-${lang}`, <QueryClientProvider client={new QueryClient()}><PendingDeletion userId="me" view={view} checking={which === "checking"} retry={() => {}} /></QueryClientProvider>, 200);
});

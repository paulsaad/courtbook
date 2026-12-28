import { NOW } from "../fixtures";
jest.mock("expo-router", () => ({ router: { push() {}, back() {} }, Stack: { Screen: () => null } }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en", which = process.env.UX_WHICH ?? "requested";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("deletiongate", async () => {
  const { PendingDeletion } = require("../../../components/DeletionGate");
  const view = which === "requested" ? { kind: "requested", requestedAt: "2026-12-28T10:00:00Z" } : which === "held" ? { kind: "closed", status: "held" } : which === "unknown" ? { kind: "unknown" } : { kind: "closed", status: "closing" };
  await snapshot(`deletiongate-${which}-${tag}-${lang}`, <QueryClientProvider client={new QueryClient()}><PendingDeletion userId="me" view={view} retry={() => {}} /></QueryClientProvider>, 200);
});

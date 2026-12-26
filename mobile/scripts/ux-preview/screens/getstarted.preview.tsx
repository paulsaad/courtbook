import { NOW } from "../fixtures";
jest.mock("expo-router", () => ({ router: { push() {}, back() {} }, Stack: { Screen: () => null }, useFocusEffect: () => {} }));
jest.mock("../../../lib/testBuild", () => ({ TEST_BUILD: true }));
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../../../lib/coach/contract", () => ({ ...jest.requireActual("../../../lib/coach/contract"), readMyApplication: async () => ({ ok: true, value: { status: "submitted" } }) }));
jest.mock("../../../components/desk/ClubEntry", () => ({ ClubEntry: () => null }));
jest.mock("../../../components/ClubOwnerEntry", () => ({ ...jest.requireActual("../../../components/ClubOwnerEntry") }));
jest.mock("../../../lib/clubApplications", () => ({ ...jest.requireActual("../../../lib/clubApplications"), useMyApplications: () => ({ data: { kind: "ok", value: [] } }) }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("getstarted", async () => {
  const C = require("../../../app/get-started").default;
  await snapshot(`getstarted-${tag}-${lang}`, <QueryClientProvider client={new QueryClient()}><C /></QueryClientProvider>, 300);
});

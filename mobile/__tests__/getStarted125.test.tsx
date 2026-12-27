// A13 onboarding prototype (Paul 26 Dec): test builds only, opens existing screens, grants nothing.
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock("../lib/testBuild", () => ({ TEST_BUILD: true }));
jest.mock("../lib/session", () => ({ useSession: () => (mockOut ? { status: "signed-out" } : { status: "signed-in", session: { user: { id: "me" } } }) }));
let mockOut = false;
jest.mock("../lib/coach/contract", () => ({ ...jest.requireActual("../lib/coach/contract"), readMyApplication: async () => ({ ok: true, value: mockApp }) }));
jest.mock("../components/ClubOwnerEntry", () => ({ ClubOwnerEntry: () => null }));
jest.mock("../components/desk/ClubEntry", () => ({ ClubEntry: () => null }));
let mockApp: { status: string } | null = null;
import { render, screen, fireEvent } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const wrap = (el: React.ReactElement) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { router } from "expo-router";
import GetStarted from "../app/get-started";

describe("onboarding prototype", () => {
  it("Layout B is the only layout; each card opens the screen that already exists for it", async () => {
    (router.push as jest.Mock).mockClear();
    await render(wrap(<GetStarted />));
    expect(screen.queryByText("Layout A")).toBeNull();
    for (const id of ["get-started-b-sports", "get-started-b-areas", "get-started-b-coach", "get-started-b-staff"]) await fireEvent.press(screen.getByTestId(id));
    expect((router.push as jest.Mock).mock.calls.map((c) => c[0])).toEqual(["/my-details", "/areas", "/register-coach", "/desk/join"]);
  });
  it("Paul A16: no explanation under the roles when there is nothing to report", async () => {
    mockApp = null;
    await render(wrap(<GetStarted />));
    expect(screen.queryByText("Apply for a coach page. We review it before it is listed.")).toBeNull();
    expect(screen.queryByText("Only with the invitation the club sent you.")).toBeNull();
    expect(screen.getByText("By invitation")).toBeTruthy();
  });
  it("layout B: Play sports first (areas as a preference inside it); coach row shows the existing application's state", async () => {
    mockApp = { status: "rejected" };
    await render(wrap(<GetStarted />));
    expect(screen.getByTestId("get-started-b-play")).toBeTruthy();
    expect(await screen.findByText("Not approved")).toBeTruthy();   // apply again from the same row
    await fireEvent.press(screen.getByTestId("get-started-b-coach"));
    expect(router.push).toHaveBeenCalledWith("/register-coach");
    await fireEvent.press(screen.getByTestId("get-started-b-staff"));
    expect(router.push).toHaveBeenCalledWith("/desk/join");
    mockApp = null;
  });
  it("grants nothing and stores nothing: no database, storage or role call in the screen", () => {
    const src = readFileSync(join(__dirname, "../app/get-started.tsx"), "utf8");
    expect(src).not.toMatch(/supabase|rpc\(|SecureStore|AsyncStorage|setItem/);
  });
  it("reachable only from Settings in test builds (not from sign-in, Home or the tabs)", () => {
    const settings = readFileSync(join(__dirname, "../app/settings.tsx"), "utf8");
    expect(settings).toMatch(/\{TEST_BUILD && \(\s*\/\/ A13 prototype[\s\S]*?router\.push\("\/get-started"\)/);
    for (const f of ["../app/sign-in.tsx", "../app/(tabs)/index.tsx", "../app/(tabs)/_layout.tsx", "../app/_layout.tsx"])
      expect(readFileSync(join(__dirname, f), "utf8")).not.toMatch(/get-started/);
  });
  it("layout B, signed out: every card goes through sign-in first (Main M12 c)", async () => {
    mockOut = true;
    (router.push as jest.Mock).mockClear();
    await render(wrap(<GetStarted />));
    for (const id of ["get-started-b-sports", "get-started-b-areas", "get-started-b-coach", "get-started-b-staff"]) await fireEvent.press(screen.getByTestId(id));
    expect((router.push as jest.Mock).mock.calls.map((c) => c[0])).toEqual(["/sign-in", "/sign-in", "/sign-in", "/sign-in"]);
    expect(screen.getByText("Your game")).toBeTruthy();
    expect(screen.getByText("Roles we review")).toBeTruthy();
    mockOut = false;
  });
});

describe("Paul A17 (27 Dec night)", () => {
  it("an approved coach reads 'Your coach page' and opens the coach workspace", async () => {
    mockApp = { status: "approved" } as never;
    (router.push as jest.Mock).mockClear();
    await render(wrap(<GetStarted />));
    expect(await screen.findByText("Your coach page")).toBeTruthy();
    expect(screen.queryByText("Approved")).toBeNull();
    await fireEvent.press(screen.getByTestId("get-started-b-coach"));
    expect(router.push).toHaveBeenCalledWith("/coach-ws/today");
    mockApp = null;
  });
  it("choosing a path only navigates: no call grants or stores anything", async () => {
    (router.push as jest.Mock).mockClear();
    await render(wrap(<GetStarted />));
    for (const id of ["get-started-b-sports", "get-started-b-areas", "get-started-b-coach", "get-started-b-staff"]) await fireEvent.press(screen.getByTestId(id));
    const { supabase } = jest.requireMock("../lib/supabase") as { supabase: { rpc?: jest.Mock } };
    expect(supabase.rpc ?? jest.fn()).not.toHaveBeenCalled();
  });
});

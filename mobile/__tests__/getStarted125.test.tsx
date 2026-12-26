// A13 onboarding prototype (Paul 26 Dec): test builds only, opens existing screens, grants nothing.
jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock("../lib/testBuild", () => ({ TEST_BUILD: true }));
import { render, screen, fireEvent } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { router } from "expo-router";
import GetStarted, { GET_STARTED_PATHS } from "../app/get-started";

describe("onboarding prototype", () => {
  it("each path opens the screen that already exists for it", async () => {
    await render(<GetStarted />);
    expect(GET_STARTED_PATHS.map((p) => p.to)).toEqual(["/my-details", "/areas", "/register-coach", "/register-club", "/desk/join"]);
    await fireEvent.press(screen.getByTestId("get-started-coach"));
    expect(router.push).toHaveBeenCalledWith("/register-coach");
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
});

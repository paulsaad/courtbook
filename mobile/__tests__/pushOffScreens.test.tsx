/** Push OFF (0.8.0 core): Profile → Notifications reached by an old link shows a plain line; nothing is read, saved or asked. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/push/native", () => ({ nativePush: { permission: jest.fn(async () => "undetermined"), available: () => true, ask: jest.fn(async () => "granted") } }));
jest.mock("../lib/push/PushRoot", () => ({ registerNow: jest.fn() }));
import { render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Notifications, { PUSH_OFF_TEXT } from "../app/notifications";

it("the OFF page: the line, no switches, no 'Turn on', no push_preferences read, no permission read", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<QueryClientProvider client={qc}><Notifications /></QueryClientProvider>);
  expect(screen.getByText(PUSH_OFF_TEXT)).toBeTruthy();
  expect(screen.queryByTestId("push-pref-messages")).toBeNull();
  expect(screen.queryByText("Enable notifications")).toBeNull();
  expect(supabase.rpc).not.toHaveBeenCalled();
  const native = (jest.requireMock("../lib/push/native") as { nativePush: { permission: jest.Mock; ask: jest.Mock } }).nativePush;
  expect(native.permission).not.toHaveBeenCalled();
  expect(native.ask).not.toHaveBeenCalled();
});

it("Profile shows no Notifications entry while push is OFF (the source, read directly)", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../app/(tabs)/profile.tsx"), "utf8") as string;
  // 26 Dec UX simplification: the entry is a MenuRow in Profile's list, still behind pushOn()
  expect(src).toMatch(/userId && pushOn\(\) \? <MenuRow icon="phoneAlerts" label="Notifications"/);   // Paul 26 Dec: not the Activity bell
  expect(src.match(/label="Notifications"/g)).toHaveLength(1);
});

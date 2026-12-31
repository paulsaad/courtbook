/**
 * Unsent content belongs to one account (session recovery review, 5 Dec). When a session ends, sign-in now opens over
 * the current screen; My details kept the profile it had loaded (it loads once), so if ANOTHER account signed in, it
 * showed the first account's name and phone, and Save would have written them into the second account's profile.
 * Now the screen starts fresh for another account and keeps the typed words for the same account.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

const mockRows: Record<string, { name: string | null; phone: string | null; sports: string[] }> = {
  amira: { name: "Amira Haddad", phone: "+961 3 123 456", sports: [] },
  karim: { name: "Karim Saad", phone: "+961 70 999 888", sports: [] },
};
const mockUser = { id: "amira" as string | null };
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: jest.fn(async () => ({ data: [], error: null })),
    from: () => ({
      select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: { ...mockRows[id] }, error: null }) }) }),
      update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: "x" }], error: null }) }) }),
    }),
  },
}));
jest.mock("expo-router", () => ({ router: { back: jest.fn(), push: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
jest.mock("../lib/session", () => ({
  useSession: () => (mockUser.id ? { status: "signed-in", session: { user: { id: mockUser.id } } } : { status: "signed-out", session: null }),
}));
import MyDetails from "../app/my-details";

async function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const tree = () => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <QueryClientProvider client={qc}><MyDetails /></QueryClientProvider>
    </SafeAreaProvider>
  );
  const r = await render(tree());
  return { qc, again: () => r.rerender(tree()) };
}
const value = (id: string) => screen.getByTestId(id).props.value;

beforeEach(() => { mockUser.id = "amira"; });

it("another account signing in over My details never sees or saves the first account's name and phone", async () => {
  const s = await show();
  await waitFor(() => expect(value("details-phone")).toBe("+961 3 123 456"));
  await fireEvent.changeText(screen.getByTestId("details-name"), "Amira H. (typing)");
  mockUser.id = null; s.qc.clear(); await s.again();            // the session ended: signed out on this phone
  mockUser.id = "karim"; await s.again();                       // a different account signs in over the screen
  await waitFor(() => expect(value("details-name")).toBe("Karim Saad"));
  expect(value("details-phone")).toBe("+961 70 999 888");
  expect(screen.queryByDisplayValue(/Amira/)).toBeNull();
  expect(screen.queryByDisplayValue("+961 3 123 456")).toBeNull();
});

it("the same account signing back in keeps what it had typed", async () => {
  const s = await show();
  await waitFor(() => expect(value("details-name")).toBe("Amira Haddad"));
  await fireEvent.changeText(screen.getByTestId("details-name"), "Amira H. (typing)");
  mockUser.id = null; await s.again();
  mockUser.id = "amira"; await s.again();
  await waitFor(() => expect(value("details-name")).toBe("Amira H. (typing)"));
});

describe("useAccountKey: the owner of a screen's unsent content", () => {
  const { renderHook } = jest.requireActual("@testing-library/react-native");
  const { useAccountKey } = jest.requireActual("../lib/accountKey");
  it("same owner across a sign-out and back; a new owner only for a different account; 'none' before anyone", async () => {
    mockUser.id = null;
    const h = await renderHook(() => useAccountKey());
    expect(h.result.current).toBe("none");
    mockUser.id = "amira"; await h.rerender({});
    expect(h.result.current).toBe("amira");
    mockUser.id = null; await h.rerender({});
    expect(h.result.current).toBe("amira");      // signed out in between: still Amira's content
    mockUser.id = "amira"; await h.rerender({});
    expect(h.result.current).toBe("amira");
    mockUser.id = "karim"; await h.rerender({});
    expect(h.result.current).toBe("karim");      // another account: a fresh screen
  });
});

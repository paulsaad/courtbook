// Shared journey wiring (setupFilesAfterEnv): the app's `supabase` and session are the REAL local client
// (localSupabase.ts); the router records navigation (journeys assert where a tap leads); game writes are on (the
// local API is not one of the two real project URLs that switch them on). Everything else is the app's own code.
jest.mock("../../lib/supabase", () => jest.requireActual("./localSupabase"));
jest.mock("../../lib/session", () => {
  const { useSyncExternalStore } = jest.requireActual("react");
  const L = jest.requireActual("./localSupabase");
  return { useSession: () => { const id = useSyncExternalStore(L.subscribe, L.currentUser); return id ? { status: "signed-in", session: { user: { id }, access_token: "local" } } : { status: "signed-out" }; } };
});
jest.mock("../../lib/gameActions", () => ({ ...jest.requireActual("../../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));
jest.mock("expo-router", () => {
  const nav = jest.requireActual("./nav");
  const React = jest.requireActual("react");
  return {
    router: { push: (t: unknown) => nav.go("push", t), replace: (t: unknown) => nav.go("replace", t), navigate: (t: unknown) => nav.go("navigate", t), back: () => nav.go("back", null), dismissTo: (t: unknown) => nav.go("dismissTo", t), canGoBack: () => true },
    Stack: { Screen: () => null }, Link: () => null, usePathname: () => "/", useLocalSearchParams: () => nav.params(),
    useFocusEffect: (cb: () => (() => void) | void) => React.useEffect(cb, [cb]),
    useNavigation: () => ({ setOptions: () => {}, addListener: () => () => {} }),
  };
});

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

// Journeys render without a layout pass, so FlatList would mount only its first window (initialNumToRender) and the
// newest chat messages, which a phone scrolls to, would never exist in the tree. Journeys therefore render every row
// (virtualization is a scrolling optimization; its windowing is not what these journeys verify). The rows rendered are
// exactly the data the screen passes, so "one page, not the whole history" is still measured.
/* eslint-disable @typescript-eslint/no-explicit-any */
jest.mock("react-native/Libraries/Lists/FlatList", () => {
  const React = jest.requireActual("react");
  const { ScrollView, View } = jest.requireActual("react-native");
  const Real = jest.requireActual("react-native/Libraries/Lists/FlatList");
  const FlatAll = React.forwardRef(function FlatAll(p: any, ref: any) {
    const data: any[] = p.data ?? [];
    const keyOf: any = p.keyExtractor ?? function keyOf(_item: any, i: number) { return String(i); };
    const el = function el(C: any) { return C == null ? null : React.isValidElement(C) ? C : React.createElement(C); };
    React.useImperativeHandle(ref, function handle() { return { scrollToEnd() {}, scrollToOffset() {}, scrollToIndex() {}, scrollToItem() {} }; });
    const rows = data.map(function row(item: any, index: number) { return React.createElement(View, { key: keyOf(item, index) }, p.renderItem({ item, index, separators: {} })); });
    return React.createElement(ScrollView, { testID: p.testID, refreshControl: p.refreshControl }, el(p.ListHeaderComponent), rows.length ? rows : el(p.ListEmptyComponent), el(p.ListFooterComponent));
  });
  return { __esModule: true, ...Real, default: FlatAll };
});

// Crash reporting is off in journeys (nothing may leave the machine); its ESM build does not load in this renderer.
jest.mock("@sentry/react-native", () => new Proxy({}, { get: (_t, k) => (k === "__esModule" ? true : k === "wrap" ? (c: unknown) => c : () => undefined) }));

// WS1 (8 Dec): fail the test that leaves a React act() scope open (an un-awaited event), not the blank test after it
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("../actGuard").installActGuard();

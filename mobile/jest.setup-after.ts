// Unit and component tests (package.json jest.setupFilesAfterEnv). WS1 (8 Dec): fail the test that leaves a React act()
// scope open (an un-awaited event under @testing-library/react-native 14), not the blank test after it.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("./e2e/actGuard").installActGuard();

// 12 Dec: the map reads and checks its style before drawing (lib/mapStylePinned). Unit tests get the fixture style;
// mapStylePinned.test.ts covers the checks themselves with its own fetch stand-in.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { __setStyleLoader, buildPinnedStyle } = require("./lib/mapStylePinned");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { LIBERTY_STYLE, TILEJSON } = require("./__tests__/fixtures/mapStyleLiberty");
beforeEach(() => {
  __setStyleLoader(() => buildPinnedStyle(async (u: string) => ({ ok: true, json: async () => (u.endsWith("/styles/liberty") ? LIBERTY_STYLE : TILEJSON[u]) })));
});

// 15 Dec (Jest open-handle finding, WS16): every React Query cache a test used is cleared after the test. Clearing
// removes its queries and mutations, which cancels their garbage-collection timers (5 min by default); left alone,
// those timers kept Jest's processes alive after the run (CI: "A worker process has failed to exit gracefully").
// Test teardown only: the app keeps one client for its lifetime. Nothing is un-referenced or force-exited.
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const core = require("@tanstack/query-core") as typeof import("@tanstack/query-core");
  const used = new Set<{ clear(): void }>();
  for (const C of [core.QueryCache, core.MutationCache] as const) {
    const build = C.prototype.build as (...a: unknown[]) => unknown;
    (C.prototype as unknown as { build: typeof build }).build = function (this: { clear(): void }, ...a: unknown[]) { used.add(this); return build.apply(this, a); };
  }
  // unmount first (Testing Library's cleanup, safe to call twice): unmounting re-arms the timers of the queries it leaves
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { cleanup } = require("@testing-library/react-native") as { cleanup: () => void | Promise<void> };
  afterEach(async () => { await cleanup(); for (const c of [...used]) c.clear(); used.clear(); });
}

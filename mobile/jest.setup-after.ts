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
  // React Query's OWN timers only (gc and staleness), through its documented timeout provider: a late answer that lands
  // after a cache was cleared re-arms a timer on a detached query, which no cache can reach. Those are cancelled at the
  // end of each test file. App timers (intervals, the reservation store's re-check) do not go through this provider and
  // are never touched here, so a real app leak still keeps Jest alive and is still found.
  const rq = new Set<ReturnType<typeof setTimeout>>();
  core.timeoutManager.setTimeoutProvider({
    setTimeout: (cb: () => void, ms?: number) => { const t = setTimeout(() => { rq.delete(t); cb(); }, ms); rq.add(t); return t; },
    clearTimeout: (t: ReturnType<typeof setTimeout> | undefined) => { if (t) { rq.delete(t); clearTimeout(t); } },
    setInterval: (cb: () => void, ms?: number) => { const t = setInterval(cb, ms); rq.add(t); return t; },
    clearInterval: (t: ReturnType<typeof setInterval> | undefined) => { if (t) { rq.delete(t); clearInterval(t); } },
  } as Parameters<typeof core.timeoutManager.setTimeoutProvider>[0]);
  const clearAll = async () => { await cleanup(); for (const c of [...used]) c.clear(); used.clear(); };
  afterEach(clearAll);
  // late writes (tests that deliver an answer after a switch or after the test's own end) land after afterEach
  // synchronous on purpose: some files use fake timers, where an awaited tick would never come (each test was already
  // unmounted by afterEach)
  afterAll(() => { for (const c of [...used]) c.clear(); used.clear(); for (const t of rq) clearTimeout(t); rq.clear(); });
}

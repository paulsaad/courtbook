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

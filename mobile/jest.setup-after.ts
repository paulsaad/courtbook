// Unit and component tests (package.json jest.setupFilesAfterEnv). WS1 (8 Dec): fail the test that leaves a React act()
// scope open (an un-awaited event under @testing-library/react-native 14), not the blank test after it.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("./e2e/actGuard").installActGuard();


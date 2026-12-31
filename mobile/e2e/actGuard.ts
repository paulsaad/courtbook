/**
 * WS1 (8 Dec, afternoon): a test must not end with a React act() scope still open.
 *
 * Root cause of the "blank screen after a chat send" journeys: @testing-library/react-native 14 makes fireEvent ASYNC
 * (it wraps the handler in `await act(...)`). A test that fires without awaiting, then starts another act (a waitFor, an
 * `await act(...)`), overlaps two act scopes. React 19 reports "You seem to have overlapping act() calls" and can leave
 * its act queue installed. From then on every render in that test FILE is queued into the dead scope and never
 * committed: the next screen, even a bare <Text>, renders as null. It is a property of the test renderer's act(): the
 * app never runs inside act(), so the app cannot be in this state on a phone.
 *
 * This guard fails the test that leaves the scope open (not the innocent test after it), with the reason.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function actQueueOpen(): boolean {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const R = require("react");
  const I = R.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ?? R.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  return !!I && I.actQueue != null;
}

export function installActGuard() {
  afterEach(async () => {
    // a legitimate act that is still finishing gets a moment (its own awaits); a dead scope never closes
    for (let i = 0; i < 20 && actQueueOpen(); i++) await new Promise((r) => setTimeout(r, 50));
    if (actQueueOpen()) {
      throw new Error("A React act() scope was left open by this test (usually an un-awaited fireEvent/tap/press under " +
        "@testing-library/react-native 14). Every later render in this file would be blank. Await the event.");
    }
  });
}

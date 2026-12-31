/**
 * WS9 (8 Dec): poor network where the PHONE STILL REPORTS ONLINE (a dead Wi-Fi, a captive portal, a tower that
 * accepts and drops). The device-state journeys cover "the phone says offline"; this covers the case the phone cannot
 * see. Every read goes through the local fault proxy, which drops the connection (no_connection) or loses the answer
 * after the server acted (lose_response). Reads only: no fixture is changed.
 *
 * For each main screen, with the app's own client settings (lib/query.ts: retries, back-off):
 *   PN-1 first open with every request dropped → the screen reaches a final state (no endless "Loading") and says so;
 *        when the network comes back and the app refreshes, the real content appears and the failure line goes.
 *   PN-2 content shown, then every refresh dropped → the content stays on screen (never blanked by a failed refresh).
 *   PN-3 one answer lost on the way back (lose_response, the server did answer) → the screen still settles, no
 *        request repeated more than the retry policy allows.
 */
import type React from "react";
import { act, waitFor } from "@testing-library/react-native";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { calls, inFlight, realFetch, signIn } from "./localSupabase";
import { net, show, texts } from "./fixtures";

const A = "a0000000-0000-4000-8000-00000000000a";
const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
const fault = (f: object) => realFetch(`${env.API_URL}/__fault`, { method: "POST", body: JSON.stringify(f) });
const OUT = join(__dirname, "out", "poor-network.json");
const seen: Record<string, unknown> = {};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SCREENS: [string, () => { default: React.ComponentType }][] = [
  ["home", () => require("../../app/(tabs)/index")],
  ["courts", () => require("../../app/(tabs)/courts")],
  ["bookings", () => require("../../app/(tabs)/bookings")],
  ["games", () => require("../../app/(tabs)/games")],
  ["activity", () => require("../../app/activity")],
  ["notifications", () => require("../../app/notifications")],
  ["messages", () => require("../../app/messages")],
  ["profile", () => require("../../app/(tabs)/profile")],
];

const LOADING = /Loading|Checking/;
const FAILED = /Couldn't|Can't|offline|No connection|Check your connection|Try again/i;
/** No loading line and nothing in flight for a quiet moment: the screen has stopped by itself. */
// qc.isFetching(): a read waiting between retries has no request in flight but has not finished
async function settled(qc: { isFetching: () => number }, timeout = 45000) {
  await waitFor(() => {
    const t = texts().join(" | ");
    if (texts().length === 0 || LOADING.test(t) || inFlight.n > 0 || qc.isFetching() > 0) throw new Error(`not settled (${inFlight.n} in flight): ${t.slice(-300)}`);
  }, { timeout, interval: 250 });
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const client = () => require("../../lib/query").makeQueryClient();

beforeEach(() => { net.online(); signIn(A); calls.length = 0; });
afterEach(async () => { await fault({ clear: true }); signIn(null); });
afterAll(() => { mkdirSync(join(OUT, ".."), { recursive: true }); writeFileSync(OUT, JSON.stringify(seen, null, 2)); });

describe.each(SCREENS)("%s", (name, load) => {
  test(`PN-1 ${name}: every request dropped on first open → a final state that says so; recovers when the network returns`, async () => {
    const Screen = load().default;
    await fault({ match: "/", mode: "no_connection", count: 100000 });
    const qc = client();
    const t0 = Date.now();
    const { unmount } = await show(<Screen />, {}, qc);
    await settled(qc);
    const failedAt = Date.now() - t0, failedText = texts().join(" | ");
    const failedCalls = calls.length;
    const failedCallList = calls.map((c) => `${c.method} ${c.url.replace(/^https?:\/\/[^/]+/, "").slice(0, 70)}`);
    await fault({ clear: true });
    calls.length = 0;
    await act(async () => { await qc.refetchQueries({ type: "active" }); });   // what a return to the app or a reconnect does
    await settled(qc);
    const after = texts().join(" | ");
    seen[`PN-1 ${name}`] = { failedAfterMs: failedAt, requestsWhileFailing: failedCalls, shownWhileFailing: failedText.slice(0, 900), failureLines: [...new Set(failedText.split(" | ").filter((l) => FAILED.test(l)))], callsWhileFailing: [...new Set(failedCallList)], recoveredRequests: calls.length, shownAfter: after.slice(0, 200) };
    // the screen says it could not load (not a blank or a spinner); a screen that reads nothing (Notifications with push
    // OFF shows a fixed line) has nothing to fail and is recorded as such
    if (failedCalls > 0) expect(failedText).toMatch(FAILED);
    // and says it soon: React Query's first try + 2 retries (1 s, 2 s back-off) is about 4 s; before the WS9 fix the
    // client library's own GET retries ran under each of them and Activity sat on "Loading" for 24 s
    expect(failedAt).toBeLessThan(10000);
    expect(after).not.toMatch(/Couldn't load/);        // and the failure line goes once the data arrives
    await unmount();
  }, 120000);

  test(`PN-2 ${name}: content shown, then every refresh dropped → the content stays`, async () => {
    const Screen = load().default;
    const qc = client();
    const { unmount } = await show(<Screen />, {}, qc);
    await settled(qc);
    // relative times move on by themselves ("1 min ago" → "2 min ago"): compare with the numbers taken out
    const plain = (xs: string[]) => xs.map((t) => t.replace(/\d+/g, "#"));
    const before = plain(texts());
    await fault({ match: "/", mode: "no_connection", count: 100000 });
    calls.length = 0;
    await act(async () => { await qc.refetchQueries({ type: "active" }); });
    await settled(qc);
    const after = plain(texts());
    const kept = before.filter((t) => after.includes(t)).length;
    seen[`PN-2 ${name}`] = { textsBefore: before.length, textsAfter: after.length, kept, refreshRequests: calls.length, added: after.filter((t) => !before.includes(t)).slice(0, 5) };
    expect(kept).toBeGreaterThanOrEqual(Math.floor(before.length * 0.9));   // nothing blanked (a notice may be added)
    await unmount();
  }, 120000);

  test(`PN-3 ${name}: one answer lost after the server acted → settles; no request beyond the retry policy`, async () => {
    const Screen = load().default;
    await fault({ match: "/", mode: "lose_response", count: 1 });
    const qc = client();
    const { unmount } = await show(<Screen />, {}, qc);
    await settled(qc);
    const keys = calls.map((c) => `${c.method} ${c.url} ${c.body}`);
    const most = Math.max(0, ...Object.values(keys.reduce((a: Record<string, number>, k) => { a[k] = (a[k] ?? 0) + 1; return a; }, {})));
    seen[`PN-3 ${name}`] = { requests: calls.length, mostRepeats: most, shown: texts().join(" | ").slice(0, 200) };
    expect(most).toBeLessThanOrEqual(3);               // first try + at most 2 retries (shouldRetryRead)
    expect(texts().join(" ")).not.toMatch(/Couldn't load/);   // one lost answer is absorbed by a retry
    await unmount();
  }, 120000);
});

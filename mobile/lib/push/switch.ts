import * as Updates from "expo-updates";
import { CLOSED_TEST_CHANNEL } from "../variant";

/**
 * Push for 0.8.0 core qualification: OFF unless the bundle is built (or updated) with EXPO_PUBLIC_PUSH=1.
 *
 * OFF means the app never: asks the OS for notification permission, fetches an Expo push token (which itself sends
 * Expo an installation id), registers this phone with MatchSlot, answers a possession challenge, defines or keeps the
 * Android background task, listens for received or tapped pushes, or applies a badge from one. What it still does:
 * retire a binding left by an earlier build (forget_push_device with the stored secret, then nothing stored) and
 * unregister a background task an earlier build registered. The Bell and in-app counts are unaffected.
 * Turning push ON is a release decision (a build or an update, with Paul's authorization), never a runtime toggle.
 */
export function pushOn(channel: string | null = installedChannel()): boolean {
  // 18 Dec (Paul: push off in the closed test at first). The closed-test binary (live package on the staging database)
  // shares its EAS environment with the staging app, and EAS environment variables win over eas.json, so the bundle can
  // carry EXPO_PUBLIC_PUSH=1 from staging. The binary's own update channel, fixed at build time, turns push off there.
  // The build and update guards accept the push switch for the closed test ONLY while this line exists
  // (scripts/feature-scope.mjs closedTestPushGateProblem; config/buildGuard.js).
  if (channel === CLOSED_TEST_CHANNEL) return false;   // closed-test push gate
  return process.env.EXPO_PUBLIC_PUSH === "1";
}

/** The update channel the installed binary was built for; null when unknown (development, tests). */
function installedChannel(): string | null {
  try { return Updates.channel ?? null; } catch { return null; }
}

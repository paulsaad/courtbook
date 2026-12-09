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
export function pushOn(): boolean {
  return process.env.EXPO_PUBLIC_PUSH === "1";
}

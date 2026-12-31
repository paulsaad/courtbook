/**
 * The emulator-screenshot switch, and the gate around its sample data (lib/e2eGamesData.ts: made-up games and players).
 * 11 Dec, WS6: the artifact scan found that sample data inside every release bundle (unreachable, but shipped). The
 * data module is now required only in development and emulator bundles; in a release bundle the condition below is a
 * constant false, Metro drops the branch before collecting dependencies, and e2eGamesData.ts is not bundled
 * (check-release-excludes.sh proves it on the real export, the emulator bundle as control). Keep the condition written
 * out literally at the require.
 */
import type * as Data from "./e2eGamesData";
export const E2E_SCREENS = process.env.EXPO_PUBLIC_E2E === "1";
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const e2eData: typeof Data | null = __DEV__ || process.env.EXPO_PUBLIC_E2E === "1" ? require("./e2eGamesData") : null;

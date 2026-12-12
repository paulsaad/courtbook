import type { sampleSource as SampleSourceFn, SAMPLE_TEXT as SampleText } from "./sample";

/**
 * Review 10 Dec: the sample club, its sample data and the button that switches between them must never reach a public
 * (store) build. Runtime checks alone (TEST_BUILD) would still ship the sample module inside the bundle, so it is
 * excluded at build time instead: the sample module is required only in development bundles (__DEV__) and emulator /
 * screenshot bundles (EXPO_PUBLIC_E2E=1). In every release bundle (staging, preview, pilot, production) the condition
 * is a constant false, Metro removes the branch before collecting dependencies, and lib/desk/sample.ts is not in the
 * bundle at all. Proven on the real production export by scripts/check-release-excludes.sh (markers below), with the
 * E2E export as the positive control.
 *
 * Keep the condition written out literally at this require: a variable in between would defeat the removal.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const loadSample: typeof SampleSourceFn | null = __DEV__ || process.env.EXPO_PUBLIC_E2E === "1" ? require("./sample").sampleSource : null;
export const SAMPLE_BUNDLED = loadSample !== null;
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const sampleText: typeof SampleText | null = __DEV__ || process.env.EXPO_PUBLIC_E2E === "1" ? require("./sample").SAMPLE_TEXT : null;

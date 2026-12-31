import * as Updates from "expo-updates";
import { installedVariant } from "./appIdentity";

/**
 * Test-only tools (the component preview, reservation faults) exist only in test builds: development builds, the
 * live app's internal `preview` channel, and the CourtBook Staging app. Never in a store build — the live app on
 * `production`, the Google Play `pilot` channel, or any other channel. Store review, 29 Nov: the preview link used
 * to be hidden only on `production`, so a Play pilot build would have shown it.
 */
export function isTestBuild(dev: boolean, channel: string | null | undefined, variant: string | null): boolean {
  return dev || channel === "preview" || variant === "staging";
}

export const TEST_BUILD = isTestBuild(__DEV__, Updates.channel, installedVariant);

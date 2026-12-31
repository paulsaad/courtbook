/**
 * Test fixture: the read rules switched off, for screen tests about something else (payment lines, contact actions).
 * The read rules themselves are tested in seenTracker, readRulesScreens and gameScreensUI.
 */
import type { ReactNode } from "react";
export const ctx = { register: () => () => {}, check: () => {}, newRegions: new Set<string>(), viewportRef: () => {}, onScroll: () => {} };
export const useSeenScreen = () => ({ tracker: null, ctx, newIds: new Set<string>(), onScroll: () => {}, viewportRef: () => {} });
export const SeenProvider = ({ children }: { children: ReactNode }) => <>{children}</>;
export const SeenRegion = ({ children }: { children: ReactNode }) => <>{children}</>;
export const useIsNew = () => false;
export const useSeenScroll = () => ({});

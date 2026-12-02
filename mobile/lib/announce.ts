import { isValidElement, useEffect, useRef, type ReactNode } from "react";
import { AccessibilityInfo, Platform } from "react-native";

/**
 * Messages that appear after an action ("Couldn't save…", "Your booking went through") must be read out to TalkBack and
 * VoiceOver users, who are not looking at the place where they appear. The `alert` role alone does not do it in React
 * Native 0.88: Android only names the role ("Alert"), iOS maps it to nothing (release pass, 2 Dec).
 *
 * - iOS has no live regions: announce each new or changed message.
 * - Android, view that is a live region ("polite", as alert Texts are): the live region speaks a change while the view
 *   is on screen, but not a view that has just appeared (the change event comes from its parent). So announce only when
 *   the message appears (it was empty before) and leave later changes to the live region. Never both for one change.
 * - Android, view that is not a live region (banners and pages that swap views, lib callers pass liveRegion: false):
 *   announce each new or changed message, as on iOS.
 */
export function shouldAnnounce(os: string, liveRegion: boolean, message: string | null, previous: string | null): boolean {
  if (!message || message === previous) return false;
  if (os === "ios") return true;
  if (os === "android") return liveRegion ? previous === null : true;
  return false;
}

/** Read `message` out when it appears or changes. Pass null while nothing is shown, so the next message counts as new. */
export function useAnnounce(message: string | null | undefined, opts: { liveRegion?: boolean } = {}) {
  const previous = useRef<string | null>(null);
  const text = message ? message : null;
  const liveRegion = opts.liveRegion ?? false;
  useEffect(() => {
    if (shouldAnnounce(Platform.OS, liveRegion, text, previous.current)) AccessibilityInfo.announceForAccessibility(text!);
    previous.current = text;
  }, [text, liveRegion]);
}

/** The words of a Text's children, if they are only text (otherwise null: nothing is announced). */
export function plainText(children: ReactNode): string | null {
  if (children === null || children === undefined || typeof children === "boolean") return "";
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) {
    let out = "";
    for (const c of children) { const t = plainText(c); if (t === null) return null; out += t; }
    return out;
  }
  if (isValidElement(children)) return null;
  return null;
}

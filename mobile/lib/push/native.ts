/**
 * The only file that touches expo-notifications (and expo-task-manager), so everything else is pure and testable, and
 * a build without the native module (Expo Go, jest) degrades to "push unavailable" instead of crashing.
 */
import { Platform } from "react-native";

type N = typeof import("expo-notifications");
let mod: N | null | undefined;
export function notifications(): N | null {
  if (mod !== undefined) return mod;
  try { mod = require("expo-notifications") as N; } catch { mod = null; }
  return mod;
}

export type Presented = { identifier: string; data: unknown };

export const nativePush = {
  available: () => notifications() !== null && (Platform.OS === "ios" || Platform.OS === "android"),
  platform: (): "ios" | "android" | null => (Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : null),
  async presented(): Promise<Presented[]> {
    const n = notifications();
    if (!n) return [];
    try {
      const list = await n.getPresentedNotificationsAsync();
      return list.map((x) => ({ identifier: x.request.identifier, data: x.request.content.data }));
    } catch { return []; }
  },
  async dismiss(identifier: string): Promise<void> {
    try { await notifications()?.dismissNotificationAsync(identifier); } catch { /* best effort */ }
  },
  async dismissAll(): Promise<void> {
    try { await notifications()?.dismissAllNotificationsAsync(); } catch { /* best effort */ }
  },
  async setBadge(n: number): Promise<boolean> {
    try { return (await notifications()?.setBadgeCountAsync(Math.max(0, n))) ?? false; } catch { return false; }
  },
  async permission(): Promise<"granted" | "denied" | "undetermined"> {
    const n = notifications();
    if (!n) return "denied";
    try { const s = await n.getPermissionsAsync(); return s.granted ? "granted" : s.canAskAgain ? "undetermined" : "denied"; } catch { return "denied"; }
  },
  async ask(): Promise<"granted" | "denied"> {
    const n = notifications();
    if (!n) return "denied";
    try { const s = await n.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } }); return s.granted ? "granted" : "denied"; } catch { return "denied"; }
  },
  async token(projectId: string): Promise<string | null> {
    try { return (await notifications()?.getExpoPushTokenAsync({ projectId }))?.data ?? null; } catch { return null; }
  },
  async unregister(): Promise<void> {
    try { await notifications()?.unregisterForNotificationsAsync(); } catch { /* best effort (O10, to verify on devices) */ }
  },
};

import * as SecureStore from "expo-secure-store";
import { pushOn } from "./switch";
import { nativePush } from "./native";
import { registerNow } from "./PushRoot";

/**
 * The permission is asked at a meaningful moment (plan §3.3): after the first booking, after first posting or joining a
 * game, or from Profile → Notifications. Never at launch. Asked only while the phone has not answered yet; refused →
 * the app works fully, and Profile → Notifications says notifications are off in the phone's settings.
 */
export async function askForPushAtMoment(): Promise<void> {
  if (!pushOn() || !nativePush.available()) return;   // push OFF: the OS permission is never asked
  if ((await nativePush.permission()) !== "undetermined") return;
  if ((await nativePush.ask()) === "granted") await registerNow();
}

/**
 * 13 Dec (Paul: a concise explanation before the system question, consistent with the existing UI). iOS asks only
 * once, and the number on the app icon depends on the answer, so the meaningful moments (first booking, joining a game)
 * show one card first: "Enable notifications" opens the system question, "Not now" stops the card for good on this
 * phone (Profile → Notifications still offers it). Shown only while push is ON, the phone supports it and the phone has
 * not answered: with push off (0.9.0 as built) it never appears.
 */
export const PUSH_EXPLAIN_TITLE = "Stay in the loop";   // wording approved by Paul, 13 Dec
export const PUSH_EXPLAIN_BODY = "Get notified about booking updates, game requests and new messages.";
export const PUSH_ENABLE_LABEL = "Enable notifications";
export const PUSH_LATER_LABEL = "Not now";
const DISMISSED = "push-explainer-dismissed";
export async function pushExplainerDue(): Promise<boolean> {
  if (!pushOn() || !nativePush.available()) return false;
  if ((await nativePush.permission()) !== "undetermined") return false;
  try { return (await SecureStore.getItemAsync(DISMISSED)) !== "1"; } catch { return false; }
}
export async function dismissPushExplainer(): Promise<void> {
  try { await SecureStore.setItemAsync(DISMISSED, "1"); } catch { /* shown again at the next moment at worst */ }
}

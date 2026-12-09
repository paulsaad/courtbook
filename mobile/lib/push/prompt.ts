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

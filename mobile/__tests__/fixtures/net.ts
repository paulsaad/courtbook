import { onlineManager } from "@tanstack/react-query";
import { connectivity } from "../../lib/connectivityLive";

/**
 * Tests: the phone's connection, as both signals see it (lib/connectivity.ts). A plain on/off is a lost or regained
 * connection (isConnected), which both the display and the safeguards follow at once.
 */
export function setNet(online: boolean): void {
  if (!online) connectivity.__endResumeGrace();   // 0.8.0: a plain "off" here is a definitive loss (lib/connectivity.ts rule 1)
  connectivity.report({ isConnected: online, isInternetReachable: online });
  onlineManager.setOnline(online);
}

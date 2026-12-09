import { onlineManager } from "@tanstack/react-query";
import { connectivity } from "../../lib/connectivityLive";

/**
 * Tests: the phone's connection, as both signals see it (lib/connectivity.ts). A plain on/off is a lost or regained
 * connection (isConnected), which both the display and the safeguards follow at once.
 */
export function setNet(online: boolean): void {
  connectivity.report({ isConnected: online, isInternetReachable: online });
  onlineManager.setOnline(online);
}

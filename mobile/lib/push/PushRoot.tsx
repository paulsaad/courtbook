import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { router } from "expo-router";
import Constants from "expo-constants";
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "../session";
import { supabase } from "../supabase";
import { connectivity } from "../connectivityLive";
import { refreshCounts } from "../activity";
import { nativePush, notifications } from "./native";
import { parsePush, pushTarget } from "./payload";
import { applyBadge, clearOtherAccounts, clearRead, resetTray } from "./tray";
import { PushDevice, parseRegisterAnswer } from "./device";
import { showInForeground } from "./foreground";
import { onScreen } from "./onScreen";

/**
 * Native push and the app icon badge (0.8.0 plan §3; CONTRACT-080 §3, §5). Mounted once at the root.
 *  - Inert until the person allowed notifications (the permission is asked at a meaningful moment: lib/push/prompt.ts)
 *    and the server has the functions; nothing here can affect reserving, cancelling or paying (§3.9): it only binds
 *    the device, sets the badge, clears the tray and navigates on a tap.
 *  - Three Android channels (Messages, Games, Bookings), named so the phone's settings read well.
 */
export const ANDROID_CHANNELS = [
  { id: "messages", name: "Messages" },
  { id: "games", name: "Games" },
  { id: "bookings", name: "Bookings" },
] as const;
const BADGE_TASK = "matchslot-badge-sync";

const store = {
  get: (k: string) => SecureStore.getItemAsync(k),
  set: (k: string, v: string) => SecureStore.setItemAsync(k, v),
  del: (k: string) => SecureStore.deleteItemAsync(k),
};
export const device = new PushDevice({
  store,
  newId: () => Crypto.randomUUID(),
  register: async (a) => { const { data, error } = await supabase.rpc("register_push_device", { p_installation: a.p_installation, p_token: a.p_token, p_platform: a.p_platform, p_build: a.p_build }); if (error) throw error; return parseRegisterAnswer(data); },
  forget: async (a) => { const { data, error } = await supabase.rpc("forget_push_device", { p_installation: a.p_installation, p_device_secret: a.p_device_secret }); if (error) throw error; return data === "stale" ? "stale" : "forgotten"; },
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
});

const projectId = () => (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? "";
const build = () => `${Application.nativeApplicationVersion ?? "?"}(${Application.nativeBuildVersion ?? "?"})`;

/** Bind this phone to the signed-in account (or heartbeat) and re-base the badge. Only with the permission granted. */
export async function registerNow(): Promise<void> {
  const platform = nativePush.platform();
  if (!platform || !nativePush.available()) return;
  if ((await nativePush.permission()) !== "granted") return;
  const token = await nativePush.token(projectId());
  if (!token) return;
  const a = await device.register(token, platform, build());
  if (a) await applyBadge(a.badge, a.g);
}

/** A sync (also from the Android background task): the badge if its generation is newer; the clears always. */
async function onSync(data: unknown, me: string | null): Promise<void> {
  const p = parsePush(data);
  if (!p || p.t !== "r" || !me || p.p !== me) return;
  await applyBadge(p.badge, p.g);
  await clearRead(p.clear);
}

// Android: data-only badge syncs reach a closed app through a background task (best effort: [V4]).
const TaskManager = (() => { try { return require("expo-task-manager") as typeof import("expo-task-manager"); } catch { return null; } })();
let signedInId: string | null = null;
if (TaskManager && Platform.OS === "android") {
  try {
    TaskManager.defineTask(BADGE_TASK, async ({ data }) => {
      const raw = (data as { data?: unknown; notification?: { data?: unknown } } | undefined);
      const payload = raw?.data ?? raw?.notification?.data;
      const parsed = typeof payload === "string" ? (() => { try { return JSON.parse(payload); } catch { return null; } })() : payload;
      await onSync(parsed, signedInId ?? (await supabase.auth.getSession()).data.session?.user.id ?? null);
    });
  } catch { /* defined once */ }
}

export function PushRoot(): null {
  const session = useSession();
  const me = session.status === "signed-in" ? session.session.user.id : null;
  const qc = useQueryClient();
  const meRef = useRef(me);
  meRef.current = me;
  signedInId = me;
  const previous = useRef<string | null | undefined>(undefined);

  // launch: a stored forget first (O2), the channels, the foreground handler, the background task
  useEffect(() => {
    const n = notifications();
    if (!n || !nativePush.available()) return;
    void device.sendPendingForget();
    if (Platform.OS === "android") for (const c of ANDROID_CHANNELS) void n.setNotificationChannelAsync(c.id, { name: c.name, importance: n.AndroidImportance.HIGH }).catch(() => {});
    n.setNotificationHandler({
      handleNotification: async (notice) => {
        const p = parsePush(notice.request.content.data);
        const show = showInForeground(p, meRef.current, { chat: onScreen.chat(), game: onScreen.game() });
        if (p && p.t !== "r" && p.p === meRef.current) refreshCounts(qc);       // the counts are the server's: read again
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      },
    });
    if (TaskManager && Platform.OS === "android") void n.registerTaskAsync(BADGE_TASK).catch(() => {});
    const received = n.addNotificationReceivedListener((notice) => { void onSync(notice.request.content.data, meRef.current); });
    const tapped = n.addNotificationResponseReceivedListener((r) => {
      const t = pushTarget(parsePush(r.notification.request.content.data), meRef.current);
      router.push(t as never);   // only navigates: nothing is marked, reserved, cancelled or paid
    });
    const token = n.addPushTokenListener(() => { void registerNow(); });
    const reconnect = connectivity.subscribeReachable((online) => { if (online) void device.sendPendingForget(); });
    return () => { received.remove(); tapped.remove(); token.remove(); reconnect(); };
  }, [qc]);

  // a tap that launched the app (cold start), once a session is known
  const coldDone = useRef(false);
  useEffect(() => {
    const n = notifications();
    if (!n || coldDone.current || session.status === "loading") return;
    coldDone.current = true;
    void n.getLastNotificationResponseAsync().then((r) => {
      if (!r) return;
      router.push(pushTarget(parsePush(r.notification.request.content.data), meRef.current) as never);
    }).catch(() => {});
  }, [session.status]);

  // sign-in, sign-out and account switch (O1, O4, O7): the tray and badge belong to one account at a time
  useEffect(() => {
    if (session.status === "loading") return;
    const before = previous.current;
    previous.current = me;
    if (before === undefined) { if (me) void registerNow(); return; }   // launch: heartbeat
    if (before === me) return;
    void (async () => {
      await resetTray();                                  // another account's notifications never stay on screen
      if (before && !me) await device.beforeSignOut();    // signed out by any path: forget with the stored secret
      if (me) await registerNow();                        // a new account binds this phone in one statement (O4)
    })();
  }, [me, session.status]);

  // back in front: heartbeat (re-bases the badge), and anything delivered for another account removed
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      void device.sendPendingForget();
      void clearOtherAccounts(meRef.current);
      if (meRef.current) void registerNow();
    });
    return () => sub.remove();
  }, []);
  return null;
}

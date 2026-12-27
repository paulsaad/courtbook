import { sendPushLanguage } from "./language";
import { isArabic } from "../i18n";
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
import { tr } from "../i18n";
import { nativePush, notifications } from "./native";
import { parseProofPush, parsePush } from "./payload";
import { handleTap } from "./taps";
import { applyBadge, clearOtherAccounts, clearRead, resetTray, setAccount, trayAccount } from "./tray";
import { PushDevice, parseConfirmAnswer, parseForgetAnswer, parseRegisterAnswer, type Owner } from "./device";
import { cacheGeneration } from "../cacheGeneration";
import { showInForeground } from "./foreground";
import { onScreen } from "./onScreen";
import { pushOn } from "./switch";

/**
 * Native push and the app icon badge (0.8.0 plan §3; CONTRACT-080 §3, §5). Mounted once at the root.
 *  - Inert until the person allowed notifications (the permission is asked at a meaningful moment: lib/push/prompt.ts)
 *    and the server has the functions; nothing here can affect reserving, cancelling or paying (§3.9): it only binds
 *    the device, sets the badge, clears the tray and navigates on a tap.
 *  - Three Android channels (Messages, Games, Bookings), named so the phone's settings read well.
 */
export const ANDROID_CHANNELS = [
  { id: "messages", name: "Messages", description: "New messages in your game chats." },
  { id: "games", name: "Games", description: "Join requests and changes to games you organise or play in." },
  { id: "bookings", name: "Bookings", description: "Confirmations, changes and cancellations of your court bookings." },
  { id: "account", name: "Account", description: "Decisions on your club or coach application, and new applications for MatchSlot's team." },
  { id: "lessons", name: "Lessons", description: "New, changed and cancelled coaching lessons." },
] as const;
const BADGE_TASK = "matchslot-badge-sync";

const store = {
  get: (k: string) => SecureStore.getItemAsync(k),
  set: (k: string, v: string) => SecureStore.setItemAsync(k, v),
  del: (k: string) => SecureStore.deleteItemAsync(k),
};
/** The signed-in account (set by PushRoot) and its session generation: an operation belongs to both. */
let signedInId: string | null = null;
export const currentOwner = (): Owner | null => (signedInId ? { userId: signedInId, generation: cacheGeneration() } : null);
export const isCurrentOwner = (o: Owner) => o.userId === signedInId && o.generation === cacheGeneration();
/** Set from the session (PushRoot's render); exported for tests. */
export function setSignedIn(id: string | null): void { signedInId = id; }

export const device = new PushDevice({
  store,
  newId: () => Crypto.randomUUID(),
  register: async (a) => { const { data, error } = await supabase.rpc("register_push_device", { p_installation: a.p_installation, p_token: a.p_token, p_platform: a.p_platform, p_build: a.p_build, p_rotate: a.p_rotate, p_current_secret: a.p_current_secret }); if (error) throw error; return parseRegisterAnswer(data); },
  // only the exact contract answers acknowledge a forget; anything else keeps it pending (overnight review §4.4)
  forget: async (a) => { const { data, error } = await supabase.rpc("forget_push_device", { p_installation: a.p_installation, p_device_secret: a.p_device_secret }); if (error) throw error; return parseForgetAnswer(data); },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  isCurrent: isCurrentOwner,
  // P-801 (0135): the challenge answer; a database without it (PGRST202) answers nothing (confirmToken reports nothing)
  confirm: async (a) => { const { data, error } = await supabase.rpc("confirm_push_token", { p_installation: a.p_installation, p_device_secret: a.p_device_secret, p_nonce: a.p_nonce }); if (error) throw error; return parseConfirmAnswer(data); },
});

const projectId = () => (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? "";
const build = () => `${Application.nativeApplicationVersion ?? "?"}(${Application.nativeBuildVersion ?? "?"})`;

/**
 * Bind this phone to the signed-in account (or heartbeat) and re-base the badge. The owner (account + session
 * generation) is captured FIRST: if it changes while the permission or the token is being read, nothing is sent; the
 * device queue checks it again before sending and after the answer. Permission turned off: this phone is unbound.
 */
export async function registerNow(): Promise<void> {
  if (!pushOn()) return;                       // push OFF: no token is fetched and nothing is registered (lib/push/switch)
  const owner = currentOwner();
  const platform = nativePush.platform();
  if (!owner || !platform || !nativePush.available()) return;
  const permission = await nativePush.permission();
  // a 'denied' that answers after an account change belongs to the previous owner: it must not unbind the next one
  // (§19, 7 Dec); the switch itself already forgot the previous owner's binding (beforeSignOut)
  if (permission !== "granted") { if (permission === "denied" && isCurrentOwner(owner)) await device.unbind(); return; }
  const token = await nativePush.token(projectId());
  if (!token || !isCurrentOwner(owner)) return;
  const r = await device.register(token, platform, build(), owner);
  if ((r.kind === "bound" || r.kind === "heartbeat") && isCurrentOwner(owner)) {
    await applyBadge(r.badge, r.g, owner.userId);
    // A7: the lock-screen texts in this phone's interface language (best effort; never blocks the badge or the binding)
    void sendPushLanguage((a) => supabase.rpc("set_push_language", a), owner.userId, await device.installation(), isArabic ? "ar" : "en", () => isCurrentOwner(owner));
  }
}

/**
 * A push received while the app is in front: whether to show it, and (for this account's notice or chat) a fresh count
 * read. The same function serves the native handler and the test-build diagnostics (lib/push/diagnostics.ts).
 */
export function onForeground(data: unknown, me: string | null, refresh: () => void): boolean {
  const p = parsePush(data);
  const show = showInForeground(p, me, { chat: onScreen.chat(), game: onScreen.game(), lesson: onScreen.lesson() });
  if (p && p.t !== "r" && p.p === me) refresh();       // the counts are the server's: read again
  return show;
}

/** P-801 (0135): a challenge naming THIS installation is answered for the signed-in account; anything else is ignored. */
export async function onProof(data: unknown, me: string | null): Promise<void> {
  if (!pushOn()) return;                       // push OFF: a challenge is never answered
  const v = parseProofPush(data);
  const owner = currentOwner();
  if (!v || !me || !owner || owner.userId !== me) return;
  await device.confirmToken(v.i, v.n, owner);
}

/** A sync (also from the Android background task): for the current account only; the badge if newer, the clears always. */
export async function onSync(data: unknown, me: string | null): Promise<void> {
  const p = parsePush(data);
  if (!p || p.t !== "r" || !me || p.p !== me || trayAccount() !== me) return;
  await applyBadge(p.badge, p.g, me);
  await clearRead(p.clear, me);
}

/**
 * The Android background task's body (exported for tests). A closed app starts with no state: the account is the
 * stored session's, and the tray state is set for it. If the owner changes while the stored session is being read
 * (the app opened and someone signed out or switched: the cache generation moves), the late answer is stale and
 * nothing is applied (§19, 7 Dec).
 */
export async function badgeTask(data: unknown, storedSessionUser: () => Promise<string | null>): Promise<void> {
  const raw = (data as { data?: unknown; notification?: { data?: unknown } } | undefined);
  const payload = raw?.data ?? raw?.notification?.data;
  const parsed = typeof payload === "string" ? (() => { try { return JSON.parse(payload); } catch { return null; } })() : payload;
  let me = signedInId;
  if (!me) {
    const gen = cacheGeneration();
    const stored = await storedSessionUser().catch(() => null);
    if (gen !== cacheGeneration() || signedInId !== null) return;   // the owner changed meanwhile: not this task's to apply
    me = stored;
  }
  if (me && trayAccount() === null) setAccount(me);
  await onSync(parsed, me);
}

// Android: data-only badge syncs reach a closed app through a background task (best effort: [V4]).
const TaskManager = (() => { try { return require("expo-task-manager") as typeof import("expo-task-manager"); } catch { return null; } })();
if (TaskManager && Platform.OS === "android" && pushOn()) {
  try {
    TaskManager.defineTask(BADGE_TASK, async ({ data }) => badgeTask(data, async () => (await supabase.auth.getSession()).data.session?.user.id ?? null));
  } catch { /* defined once */ }
}

/**
 * Push OFF (lib/push/switch): retire what an earlier build may have left on this phone, once per launch, and nothing
 * else. A stored binding is forgotten on the server with its own secret (the existing sign-out path: the secret is
 * moved to a pending forget and removed, then sent; offline it is sent on a later launch). A background task an
 * earlier build registered is unregistered. No permission, token, registration, listener or badge.
 */
export async function retireWhenOff(d: Pick<PushDevice, "hasSecret" | "unbind" | "retryPendingForget"> = device,
  task: { registered: () => Promise<boolean>; unregister: () => Promise<void> } = backgroundTask): Promise<void> {
  if (pushOn()) return;
  try { if (await d.hasSecret()) await d.unbind(); else await d.retryPendingForget(); } catch { /* next launch */ }
  try { if (await task.registered()) await task.unregister(); } catch { /* best effort */ }
}
const backgroundTask = {
  registered: async () => (TaskManager && Platform.OS === "android" ? TaskManager.isTaskRegisteredAsync(BADGE_TASK) : false),
  unregister: async () => { if (TaskManager) await TaskManager.unregisterTaskAsync(BADGE_TASK); },
};

export function PushRoot() {
  return pushOn() ? <PushRootOn /> : <PushRootOff />;
}

function PushRootOff(): null {
  // at launch, and again on every return to the app and every reconnect, until nothing is left to retire: a forget that
  // failed (offline, an error, an unexpected answer) stays pending and is never taken as done
  useEffect(() => {
    void retireWhenOff();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") void retireWhenOff(); });
    const reconnect = connectivity.subscribeReachable((online) => { if (online) void retireWhenOff(); });
    return () => { sub.remove(); reconnect(); };
  }, []);
  return null;
}

function PushRootOn(): null {
  const session = useSession();
  const me = session.status === "signed-in" ? session.session.user.id : null;
  const qc = useQueryClient();
  const meRef = useRef(me);
  meRef.current = me;
  setSignedIn(me);
  const previous = useRef<string | null | undefined>(undefined);

  // launch: a stored forget first (O2), the channels, the foreground handler, the background task
  useEffect(() => {
    const n = notifications();
    if (!n || !nativePush.available()) return;
    void device.retryPendingForget();
    if (Platform.OS === "android") for (const c of ANDROID_CHANNELS) void n.setNotificationChannelAsync(c.id, { name: tr(c.name), description: tr(c.description), importance: n.AndroidImportance.HIGH, showBadge: true }).catch(() => {});
    n.setNotificationHandler({
      handleNotification: async (notice) => {
        const show = onForeground(notice.request.content.data, meRef.current, () => refreshCounts(qc));
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      },
    });
    if (TaskManager && Platform.OS === "android") void n.registerTaskAsync(BADGE_TASK).catch(() => {});
    const received = n.addNotificationReceivedListener((notice) => {
      void onSync(notice.request.content.data, meRef.current);
      void onProof(notice.request.content.data, meRef.current);
    });
    // only navigates: nothing is marked, reserved, cancelled or paid; each response once (lib/push/taps.ts)
    const tapped = n.addNotificationResponseReceivedListener((r) => {
      handleTap(r as never, meRef.current, (t) => router.push(t as never), () => { void n.clearLastNotificationResponseAsync?.().catch(() => {}); });
    });
    const token = n.addPushTokenListener(() => { void registerNow(); });
    const reconnect = connectivity.subscribeReachable((online) => { if (online) void device.retryPendingForget(); });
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
      handleTap(r as never, meRef.current, (t) => router.push(t as never), () => { void n.clearLastNotificationResponseAsync?.().catch(() => {}); });
    }).catch(() => {});
  }, [session.status]);

  // sign-in, sign-out and account switch (O1, O4, O7): the tray and badge belong to one account at a time
  useEffect(() => {
    if (session.status === "loading") return;
    const before = previous.current;
    previous.current = me;
    if (before === undefined) { setAccount(me); if (me) void registerNow(); return; }   // launch: heartbeat
    if (before === me) return;
    void (async () => {
      if (before && !me) await device.beforeSignOut();    // signed out by any path: the forget stored with the newest secret
      await resetTray(me);                                // another account's notifications and badge never stay
      if (me) await registerNow();                        // a new account binds this phone in one statement (O4)
    })();
  }, [me, session.status]);

  // back in front: heartbeat (re-bases the badge), and anything delivered for another account removed
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      void device.retryPendingForget();
      void clearOtherAccounts();
      if (meRef.current) void registerNow();
    });
    return () => sub.remove();
  }, []);
  return null;
}

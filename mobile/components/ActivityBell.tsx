import { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Text } from "./Text";
import { Icon, type IconName } from "./Icon";
import { useSession } from "../lib/session";
import { badgeText, useUnreadCount } from "../lib/activity";
import { useConversations } from "../lib/conversations";
import { color, font } from "../lib/theme";

/**
 * Home header icons (device test 5 Dec, decision: two icons top right, like MATCHi), in the brand row, not on a row of
 * their own:
 *   - Bell: general notifications, NOT chat messages; opens Activity.
 *   - Messages: the inbox of game conversations; its count is unread CONVERSATIONS.
 * Each has its own red count; nothing is counted twice (a chat message is only a Messages notice). Both stay visible at
 * zero. Counts are the server's (lib/activity.ts), per account (the cache is cleared on every switch). These are the
 * app's only unread indicators in the navigation: none on the Profile tab or Profile's Activity row.
 */
export function HomeHeaderIcons() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const bell = useUnreadCount({ signedIn });
  // review 5 Dec: membership read again when it can have changed; unknown is never a confirmed zero
  const convo = useConversations(signedIn);
  const chats = convo.unread;
  const agenda = convo.agenda;
  useFocusEffect(useCallback(() => {
    if (!signedIn) return;
    if (bell.isStale) void bell.refetch();
    if (chats.isStale) void chats.refetch();
    if (agenda.isStale) void agenda.refetch();
  }, [signedIn, bell.isStale, bell.refetch, chats.isStale, chats.refetch, agenda.isStale, agenda.refetch]));
  if (!signedIn) return null;
  // the last good counts stay on a failed refresh (the query keeps them); before any answer there is no number
  const nBell = bell.data ?? null;
  const nChats = convo.count;
  return (
    <View style={styles.row} testID="home-header-icons">
      <HeaderIcon icon="chat" n={nChats} label={(k) => (k ? `Messages, ${k} unread ${k === 1 ? "conversation" : "conversations"}` : "Messages")}
                  hint="Opens your game conversations" onPress={() => router.push("/messages")} testID="home-messages" />
      <HeaderIcon icon="bell" n={nBell} label={(k) => (k ? `Notifications, ${k} unread` : "Notifications")}
                  hint="Opens your notifications" onPress={() => router.push("/activity")} testID="home-activity-bell" />
    </View>
  );
}

function HeaderIcon({ icon, n, label, hint, onPress, testID }: { icon: IconName; n: number | null; label: (n: number) => string; hint: string; onPress: () => void; testID: string }) {
  const badge = n === null ? null : badgeText(n);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label(n ?? 0)} accessibilityHint={hint} onPress={onPress} hitSlop={4}
               style={({ pressed }) => [styles.icon, pressed && { opacity: 0.7 }]} testID={testID}>
      <Icon name={icon} size={22} color={color.cedar} />
      {badge ? (
        <View style={styles.badge} testID={`${testID}-badge`} accessible={false}>
          <Text style={styles.badgeText} maxFontSizeMultiplier={1.3}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Kept for existing imports: the bell alone is now part of HomeHeaderIcons. */
export const ActivityBell = HomeHeaderIcons;

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: color.card, borderWidth: 1, borderColor: color.line },
  badge: { position: "absolute", top: -2, right: -4, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: color.redInk, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: color.ground },
  badgeText: { fontFamily: font.bold, fontSize: 11, lineHeight: 14, color: color.onDark },
});

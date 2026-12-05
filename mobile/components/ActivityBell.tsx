import { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { useSession } from "../lib/session";
import { badgeText, useUnreadCount } from "../lib/activity";
import { color, font } from "../lib/theme";

/**
 * Activity on Home (device test, 5 Dec: a player accepted into a game didn't know until opening the game).
 * The bell is always shown to a signed-in player; a red count appears only while notices are unread. It is the app's ONLY
 * unread indicator in the navigation (5 Dec decision: no badge on the Profile tab or on Profile's Activity row). The
 * count is the server's, for every unread notice (lib/activity.ts useUnreadCount), per account (the cache is cleared on
 * every switch, lib/session.tsx). Refreshed: when the app opens, on return to the foreground, every 60 s while Home is
 * open, each time Home comes into view if older than 30 s, after anything is marked read, and on a Realtime change.
 */
export function ActivityBell() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const q = useUnreadCount({ signedIn });
  useFocusEffect(useCallback(() => { if (signedIn && q.isStale) void q.refetch(); }, [signedIn, q.isStale, q.refetch]));
  if (!signedIn) return null;
  const n = q.data ?? 0;
  const badge = badgeText(n);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={n ? `Activity, ${n} unread` : "Activity"}
      accessibilityHint="Opens your notifications"
      onPress={() => router.push("/activity")}
      hitSlop={4}
      style={({ pressed }) => [styles.bell, pressed && { opacity: 0.7 }]}
      testID="home-activity-bell"
    >
      <Icon name="bell" size={24} color={color.cedar} />
      {badge ? (
        <View style={styles.badge} testID="home-activity-badge" accessible={false}>
          <Text style={styles.badgeText} maxFontSizeMultiplier={1.3}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bell: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: color.card, borderWidth: 1, borderColor: color.line },
  badge: { position: "absolute", top: -2, right: -4, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: color.redInk, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: color.ground },
  badgeText: { fontFamily: font.bold, fontSize: 11, lineHeight: 14, color: color.onDark },
});

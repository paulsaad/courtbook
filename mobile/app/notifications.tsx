import { useEffect, useState, type ReactNode } from "react";
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { router, Stack } from "expo-router";
import { Icon } from "../components/Icon";
import { Text } from "../components/Text";
import { Button } from "../components/Button";
import { Empty, ErrorState, Loading } from "../components/StateView";
import { SignInPrompt } from "../components/SignInPrompt";
import { useSession } from "../lib/session";
import { nativePush } from "../lib/push/native";
import { PUSH_ENABLE_LABEL, PUSH_EXPLAIN_BODY, askForPushAtMoment } from "../lib/push/prompt";
import { usePushPrefs, useSetPushPrefs, type PushPrefs } from "../lib/push/preferences";
import { color, radius, space, elevation } from "../lib/theme";
import { pushOn } from "../lib/push/switch";

/** The one line Paul approved (plan §3.3): turning push off never touches what the app shows. */
export const PUSH_ONLY_NOTE = "Turning these off stops notifications on your phone. You still see everything in the app.";
export const OFF_IN_SETTINGS = "Notifications are off for MatchSlot in your phone's settings.";
const ROWS: { key: keyof PushPrefs; label: string; detail: string }[] = [
  { key: "messages", label: "Messages", detail: "New messages in your games' and lessons' chats" },
  { key: "games", label: "Games", detail: "Requests, answers and changes to your games" },
  { key: "bookings", label: "Bookings", detail: "Confirmations and changes to your court bookings" },
  // s12 (0160): shown only when the server has the Lessons switch
  { key: "lessons", label: "Lessons", detail: "New, changed and cancelled coaching lessons" },
];

export const PUSH_OFF_TEXT = "Phone notifications aren't available yet. Everything new for you is shown in the Bell in the app.";

/** Profile → Notifications: three switches (push only), the phone's permission state, and a way to turn it on. */
export default function Notifications() {
  const session = useSession();
  const me = session.status === "signed-in" ? session.session.user.id : null;
  const on = pushOn();
  const prefs = usePushPrefs(on ? me : null);   // push OFF: nothing is read or saved
  const save = useSetPushPrefs(me);
  const [permission, setPermission] = useState<"granted" | "denied" | "undetermined" | null>(null);
  useEffect(() => {
    if (!pushOn()) return;
    const read = () => void nativePush.permission().then(setPermission);
    read();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") read(); });   // back from Settings
    return () => sub.remove();
  }, []);

  const page = (body: ReactNode) => <View style={styles.page}><Stack.Screen options={{ title: "Notifications" }} />{body}</View>;
  // push OFF (0.8.0 core): reached only by an old link; nothing to choose, nothing asked of the phone
  if (!on) return page(<Empty title="Notifications" body={PUSH_OFF_TEXT} />);
  if (!me) return page(<SignInPrompt title="Notifications" body="Sign in to choose which notifications this phone shows." />);
  // offline before the first answer: the read is paused; say so instead of an endless "Loading" (route audit, 7 Dec)
  if (prefs.isPending && prefs.fetchStatus === "paused") return page(<Empty title="You're offline" body="Connect to the internet to see your notification choices." />);
  if (prefs.isPending) return page(<Loading label="Loading your choices" />);
  if (prefs.isError) return page(<ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />);
  const current = save.isPending && save.variables ? save.variables : prefs.data;
  return page(
    <ScrollView contentContainerStyle={styles.content}>
      {permission === "denied" ? (
        <View style={styles.card} testID="push-off">
          <Text variant="strong">{OFF_IN_SETTINGS}</Text>
          <Button label="Open settings" variant="secondary" onPress={() => void Linking.openSettings()} />
        </View>
      ) : permission === "undetermined" ? (
        <View style={styles.card} testID="push-ask">
          <Text variant="body">{PUSH_EXPLAIN_BODY}</Text>
          <Button label={PUSH_ENABLE_LABEL} onPress={() => void askForPushAtMoment().then(() => nativePush.permission().then(setPermission))} />
        </View>
      ) : null}
      <View style={styles.card}>
        {ROWS.filter((r) => typeof current[r.key] === "boolean").map((r) => (
          <View key={r.key} style={styles.row}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="strong">{r.label}</Text>
              <Text variant="secondary">{r.detail}</Text>
            </View>
            <Switch accessibilityLabel={r.label} testID={`push-pref-${r.key}`} value={current[r.key] === true} disabled={save.isPending}
                    trackColor={{ true: color.cedar, false: color.line }}
                    onValueChange={(v) => save.mutate({ ...current, [r.key]: v })} />
          </View>
        ))}
      </View>
      {save.isError ? <Text variant="caption" style={{ color: color.danger }} testID="push-pref-error">Couldn't save. Your earlier choice still applies.</Text> : null}
      <Text variant="secondary" testID="push-only-note">{PUSH_ONLY_NOTE}</Text>
      {/* Paul 26 Dec (A5): this screen chooses what reaches the phone; Activity is where everything is listed */}
      <Pressable accessibilityRole="link" onPress={() => router.push("/activity")} style={({ pressed }) => [styles.activityLink, pressed && { backgroundColor: color.pressed }]} testID="push-open-activity">
        <Icon name="bell" size={20} color={color.cedarDeep} />
        <Text variant="strong" style={{ flex: 1 }}>Open Activity</Text>
        <Icon name="chevronRight" size={18} color={color.muted} />
      </Pressable>
    </ScrollView>,
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.lg, gap: space.lg },
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.md, gap: space.md, ...elevation.card },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56 },
  activityLink: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52, paddingHorizontal: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
});

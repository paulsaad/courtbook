import { router, Stack } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../components/Text";
import { Icon, type IconName } from "../components/Icon";
import { Empty } from "../components/StateView";
import { TEST_BUILD } from "../lib/testBuild";
import { tr } from "../lib/i18n";
import { color, elevation, font, radius, space, TOUCH } from "../lib/theme";

/**
 * ONBOARDING PROTOTYPE (Paul 26 Dec, A13) — test builds only, reached from Settings; not linked from sign-in or Home
 * until Paul approves the flow. One account for everything: everyone plays; coaching and running a club are
 * applications reviewed as today, and club staff join only through a club's invitation. Each card opens the
 * screen that already exists for that path — this screen grants nothing and stores nothing.
 */
export const GET_STARTED_PATHS: { key: string; icon: IconName; title: string; line: string; to: string }[] = [
  { key: "play", icon: "players", title: "Play", line: "Add your sports and levels so games fit you.", to: "/my-details" },
  { key: "areas", icon: "pin", title: "Where you play", line: "Pick your areas to see nearby courts first.", to: "/areas" },
  { key: "coach", icon: "coach", title: "Coach", line: "Apply for a coach page. We review it before it is listed.", to: "/register-coach" },
  { key: "club", icon: "court", title: "Run a club", line: "Register your club. We review it before bookings open.", to: "/register-club" },
  { key: "staff", icon: "share", title: "Club staff", line: "Joining a club's team? Open the invitation the club sent you.", to: "/desk/join" },
];

export default function GetStarted() {
  if (!TEST_BUILD) return <><Stack.Screen options={{ title: "Get started" }} /><Empty title="Not available" body="This screen is a preview in test builds." /></>;
  return (
    <ScrollView contentContainerStyle={styles.content} testID="get-started">
      <Stack.Screen options={{ title: "Get started" }} />
      <View style={styles.lead}>
        <Text variant="title" accessibilityRole="header">Welcome to MatchSlot</Text>
        <Text variant="secondary">Everyone starts as a player. Add more whenever you like.</Text>
      </View>
      <View style={styles.list}>
        {GET_STARTED_PATHS.map((p, i) => (
          <Pressable key={p.key} accessibilityRole="button" accessibilityLabel={`${tr(p.title)}. ${tr(p.line)}`} onPress={() => router.push(p.to as never)}
            style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && { backgroundColor: color.pressed }]} testID={`get-started-${p.key}`}>
            <View style={styles.icon}><Icon name={p.icon} size={20} color={color.cedar} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.title}>{p.title}</Text>
              <Text variant="secondary">{p.line}</Text>
            </View>
            <Icon name="chevronRight" size={18} color={color.muted} />
          </Pressable>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.later} testID="get-started-later">
        <Text style={styles.laterText}>Not now</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.xl, gap: space.xl, backgroundColor: color.ground, flexGrow: 1 },
  lead: { gap: space.xs },
  list: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: "hidden", ...elevation.card },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 20, paddingHorizontal: space.lg, paddingVertical: space.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  icon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
  later: { alignSelf: "center", minHeight: TOUCH, justifyContent: "center", paddingHorizontal: space.lg },
  laterText: { fontFamily: font.semibold, fontSize: 15, color: color.cedar },
});

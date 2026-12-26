import { router, Stack } from "expo-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "../lib/session";
import { readMyApplication, STATUS_TEXT } from "../lib/coach/contract";
import { ClubOwnerEntry } from "../components/ClubOwnerEntry";
import { ClubEntry } from "../components/desk/ClubEntry";
import { Segmented } from "../components/Segmented";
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
  const [layout, setLayout] = useState<"a" | "b">("b");
  if (!TEST_BUILD) return <><Stack.Screen options={{ title: "Get started" }} /><Empty title="Not available" body="This screen is a preview in test builds." /></>;
  return (
    <ScrollView contentContainerStyle={styles.content} testID="get-started">
      <Stack.Screen options={{ title: "Get started" }} />
      {/* prototype only: Paul compares the two layouts here */}
      <Segmented<"a" | "b"> options={[{ key: "a", label: "Layout A" }, { key: "b", label: "Layout B" }]} value={layout} onChange={setLayout} />
      {layout === "a" ? <LayoutA /> : <LayoutB />}
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.later} testID="get-started-later">
        <Text style={styles.laterText}>Not now</Text>
      </Pressable>
    </ScrollView>
  );
}

/** Layout A (first version): five equal paths, roles and preferences side by side. */
function LayoutA() {
  return (
    <>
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
    </>
  );
}

/**
 * Layout B (Paul 26 Dec, A13): playing is the main path; where you play is a preference inside it, not a role. Coaching,
 * running a club and joining a club's team are capabilities added to the same account: the coach and club rows show the
 * existing application's state (in review, changes requested, not approved — with apply again), the club workspace
 * appears only when the server already lists the person as staff, and staff join only through a club's invitation.
 */
function LayoutB() {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.session.user.id : null;
  const app = useQuery({ queryKey: ["coach-application", uid ?? ""], enabled: !!uid, retry: false, queryFn: async () => { const r = await readMyApplication(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const a = app.data && app.data.status !== "withdrawn" ? app.data : null;
  const coachSub = a ? tr(STATUS_TEXT[a.status].label) : tr("Apply for a coach page. We review it before it is listed.");
  // Main M12 (c): signed out, every card goes through sign-in first
  const go = (to: string) => (uid ? router.push(to as never) : router.push("/sign-in"));
  return (
    <>
      <Text variant="heading" accessibilityRole="header">Your game</Text>
      <View style={styles.playCard} testID="get-started-b-play">
        <Text variant="title" style={{ color: color.onDark }} accessibilityRole="header">Play sports</Text>
        <Text style={{ color: color.onDarkMuted }}>Book courts, join games and find coaches. Add your sports and levels so games fit you.</Text>
        <Pressable accessibilityRole="button" onPress={() => go("/my-details")} style={({ pressed }) => [styles.playBtn, pressed && { opacity: 0.9 }]} testID="get-started-b-sports">
          <Text style={styles.playBtnText}>Add my sports</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => go("/areas")} hitSlop={8} style={{ minHeight: 44, justifyContent: "center" }} testID="get-started-b-areas">
          <Text style={{ color: color.onDark, fontFamily: font.semibold }}>Choose where you play</Text>
        </Pressable>
      </View>
      <View style={{ gap: space.xs }}>
        <Text variant="heading" accessibilityRole="header">Roles we review</Text>
        <Text variant="secondary">Same account. Each starts only after an application or a club's invitation.</Text>
      </View>
      <View style={{ gap: space.sm }}>
        <ClubEntry />
        <Pressable accessibilityRole="button" accessibilityLabel={`${tr("Coach")}. ${coachSub}`} onPress={() => go("/register-coach")}
          style={({ pressed }) => [styles.cardRow, pressed && { backgroundColor: color.pressed }]} testID="get-started-b-coach">
          <View style={styles.icon}><Icon name="coach" size={20} color={color.cedar} /></View>
          <View style={{ flex: 1, gap: 2 }}><Text style={styles.title}>Coach</Text><Text variant="secondary">{coachSub}</Text></View>
          <Icon name="chevronRight" size={18} color={color.muted} />
        </Pressable>
        <ClubOwnerEntry />
        <Pressable accessibilityRole="button" accessibilityLabel={`${tr("Join a club's team")}. ${tr("Only with the invitation the club sent you.")}`} onPress={() => go("/desk/join")}
          style={({ pressed }) => [styles.cardRow, pressed && { backgroundColor: color.pressed }]} testID="get-started-b-staff">
          <View style={styles.icon}><Icon name="share" size={20} color={color.cedar} /></View>
          <View style={{ flex: 1, gap: 2 }}><Text style={styles.title}>Join a club's team</Text><Text variant="secondary">Only with the invitation the club sent you.</Text></View>
          <Icon name="chevronRight" size={18} color={color.muted} />
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  playCard: { gap: space.md, padding: space.xl, borderRadius: radius.card, backgroundColor: color.cedarDeep },
  playBtn: { minHeight: TOUCH + 4, borderRadius: radius.md, backgroundColor: color.card, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  playBtnText: { fontFamily: font.semibold, fontSize: 16, color: color.cedarDeep },
  cardRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 20, padding: space.lg, borderRadius: radius.md, backgroundColor: color.card, borderWidth: 1, borderColor: color.line2 },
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

import { router, Stack } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "../lib/session";
import { readMyApplication, STATUS_TEXT } from "../lib/coach/contract";
import { ClubOwnerEntry } from "../components/ClubOwnerEntry";
import { ClubEntry } from "../components/desk/ClubEntry";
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

export default function GetStarted() {
  if (!TEST_BUILD) return <><Stack.Screen options={{ title: "Get started" }} /><Empty title="Not available" body="This screen is a preview in test builds." /></>;
  return (
    <ScrollView contentContainerStyle={styles.content} testID="get-started">
      <Stack.Screen options={{ title: "Get started" }} />
      {/* Paul 27 Dec (A16): Layout B chosen; the A/B switch is gone */}
      <LayoutB />
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.later} testID="get-started-later">
        <Text style={styles.laterText}>Not now</Text>
      </Pressable>
    </ScrollView>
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
  // Paul A16 (27 Dec): no explanation under the roles; only an application's state is shown
  // Main M14: an approved coach reads "Your coach page" and opens the coach workspace, not an application state
  const approved = a?.status === "approved";
  const coachSub = a && !approved ? tr(STATUS_TEXT[a.status].label) : null;
  // Main M12 (c): signed out, every card goes through sign-in first
  const go = (to: string) => (uid ? router.push(to as never) : router.push("/sign-in"));
  return (
    <>
      <Text variant="heading" accessibilityRole="header">Your game</Text>
      <View style={styles.playCard} testID="get-started-b-play">
        <Text variant="title" style={{ color: color.onDark }} accessibilityRole="header">Play sports</Text>
        <Text style={{ color: color.onDarkMuted }}>Book courts, join games and find coaches.</Text>
        <Pressable accessibilityRole="button" onPress={() => go("/my-details")} style={({ pressed }) => [styles.playBtn, pressed && { opacity: 0.9 }]} testID="get-started-b-sports">
          <Text style={styles.playBtnText}>Add my sports</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => go("/areas")} hitSlop={8} style={{ minHeight: 44, justifyContent: "center" }} testID="get-started-b-areas">
          <Text style={{ color: color.onDark, fontFamily: font.semibold }}>Choose where you play</Text>
        </Pressable>
      </View>
      <View style={{ gap: space.xs }}>
        <Text variant="heading" accessibilityRole="header">Roles we review</Text>
        <Text variant="secondary">Same account, after approval.</Text>
      </View>
      <View style={{ gap: space.sm }}>
        <ClubEntry />
        <Pressable accessibilityRole="button" accessibilityLabel={approved ? tr("Your coach page") : coachSub ? `${tr("Coach")}. ${coachSub}` : tr("Coach")} onPress={() => go(approved ? "/coach-ws/today" : "/register-coach")}
          style={({ pressed }) => [styles.cardRow, pressed && { backgroundColor: color.pressed }]} testID="get-started-b-coach">
          <View style={styles.icon}><Icon name="coach" size={20} color={color.cedar} /></View>
          <View style={{ flex: 1, gap: 2 }}><Text style={styles.title}>{approved ? "Your coach page" : "Coach"}</Text>{coachSub ? <Text variant="secondary">{coachSub}</Text> : null}</View>
          <Icon name="chevronRight" size={18} color={color.muted} />
        </Pressable>
        <ClubOwnerEntry brief />
        <Pressable accessibilityRole="button" accessibilityLabel={`${tr("Join a club's team")}. ${tr("By invitation")}`} onPress={() => go("/desk/join")}
          style={({ pressed }) => [styles.cardRow, pressed && { backgroundColor: color.pressed }]} testID="get-started-b-staff">
          <View style={styles.icon}><Icon name="share" size={20} color={color.cedar} /></View>
          <View style={{ flex: 1, gap: 2 }}><Text style={styles.title}>Join a club's team</Text><Text variant="secondary">By invitation</Text></View>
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

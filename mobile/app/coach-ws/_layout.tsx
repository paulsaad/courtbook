import { View } from "react-native";
import { translatedTitle } from "../../components/HeaderTitle";
import { tabLabel, tr } from "../../lib/i18n";
import { Redirect, Tabs, router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "../../components/Icon";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { Button } from "../../components/Button";
import { useSession } from "../../lib/session";
import { readMyCoach } from "../../lib/coach/contract";
import { color, font, space } from "../../lib/theme";

/**
 * The coach's workspace (Paul, 17–18 Dec): Today, Calendar, Clients, Money, Profile, the same shape as the club
 * workspace. Only an approved coach enters; everyone else is sent to the application. The server decides again on
 * every call.
 */
export const coachKey = (uid: string) => ["my-coach", uid] as const;
const tab = (title: string, icon: IconName) => ({
  title,
  tabBarLabel: ({ focused, color: c }: { focused: boolean; color: import("react-native").ColorValue }) => (
    <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ fontSize: 12, lineHeight: 14, fontFamily: focused ? font.semibold : font.medium, color: c }}>{tabLabel(title)}</Text>
  ),
  tabBarIcon: ({ focused }: { focused: boolean }) => <View style={{ alignItems: "center" }}><Icon name={icon} color={focused ? color.cedar : color.ink3} size={24} /></View>,
});

export default function CoachWorkspace() {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.session.user.id : null;
  const insets = useSafeAreaInsets();
  const me = useQuery({ queryKey: coachKey(uid ?? ""), enabled: !!uid, staleTime: 0, queryFn: async () => { const r = await readMyCoach(); if (!r.ok) throw new Error(r.text); return r.value; } });
  if (session.status === "loading" || (uid && me.isPending)) return <Loading label="Opening your workspace" />;
  if (!uid) return <Redirect href="/sign-in" />;
  if (me.isError) return <View style={{ padding: space.lg, gap: space.md }}><Text>Couldn&apos;t open your workspace. Check the connection.</Text><Button variant="secondary" label="Try again" onPress={() => void me.refetch()} /></View>;
  if (!me.data) return <Redirect href="/register-coach" />;
  // 18 Dec (WS1): a blocked coach sees why, not a form; lessons and clients stay closed (0159 coach_can_work refuses them)
  if (me.data.status === "blocked") return (
    <View style={{ padding: space.lg, gap: space.md }} testID="coach-blocked">
      <Text variant="title">Your coach profile is blocked</Text>
      <Text variant="secondary">Players can't find you and your workspace is closed. Contact MatchSlot if you think this is a mistake.</Text>
      <Button variant="secondary" label="Help and contact" onPress={() => router.push("/help")} testID="coach-blocked-help" />
    </View>
  );
  return (
    <Tabs screenOptions={{
      tabBarActiveTintColor: color.cedar, tabBarInactiveTintColor: color.muted,
      tabBarStyle: { backgroundColor: color.card, borderTopColor: color.line, height: 64 + insets.bottom, paddingTop: 8 },
      headerStyle: { backgroundColor: color.night }, headerTintColor: color.onDark, headerShadowVisible: false,
      headerTitle: translatedTitle, headerTitleStyle: { fontFamily: font.display, fontSize: 17 }, sceneStyle: { backgroundColor: color.ground },
    }}>
      <Tabs.Screen name="today" options={tab("Today", "home")} />
      <Tabs.Screen name="calendar" options={tab("Calendar", "calendar")} />
      <Tabs.Screen name="clients" options={tab("Clients", "players")} />
      <Tabs.Screen name="money" options={tab("Money", "coins")} />
      <Tabs.Screen name="profile" options={tab("Profile", "person")} />
    </Tabs>
  );
}

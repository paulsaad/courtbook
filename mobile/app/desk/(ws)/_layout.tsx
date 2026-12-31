import { View } from "react-native";
import { translatedTitle } from "../../../components/HeaderTitle";
import { tabLabel, tr } from "../../../lib/i18n";
import { Redirect, Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "../../../components/Icon";
import { Text } from "../../../components/Text";
import { useDesk } from "../../../lib/desk/context";
import { color, font } from "../../../lib/theme";

/**
 * The club workspace's four tabs. Reception's frequent work is one tap away (Overview with its shortcuts, Calendar,
 * Find); everything less frequent (money, closures, reports, settings, team) is under More, offered by rank. A new
 * booking is an action on Overview and on every free period of the calendar, not a tab. No club confirmed by the
 * server → back to the entry screen; nothing of a club is rendered first.
 */
const FILL: Record<string, true> = { homeFill: true, courtFill: true, playersFill: true, calendarFill: true, personFill: true };
const tab = (title: string, icon: IconName) => ({
  title,
  tabBarLabel: ({ focused, color: c }: { focused: boolean; color: import("react-native").ColorValue }) => (
    <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ fontSize: 12, lineHeight: 14, fontFamily: focused ? font.semibold : font.medium, color: c }}>{tabLabel(title)}</Text>
  ),
  tabBarIcon: ({ focused }: { focused: boolean }) => (
    <View style={{ alignItems: "center" }}>
      {/* A+ (amendment 4): the active tab is the filled emerald icon and label, no red bar */}
      <Icon name={focused && `${icon}Fill` in FILL ? (`${icon}Fill` as IconName) : icon} color={focused ? color.cedar : color.ink3} size={24} />
    </View>
  ),
});

export default function Workspace() {
  const d = useDesk();
  const insets = useSafeAreaInsets();
  if (!d.club) return <Redirect href="/desk" />;
  return (
    <Tabs screenOptions={{
      tabBarActiveTintColor: color.cedar, tabBarInactiveTintColor: color.muted,
      tabBarStyle: { backgroundColor: color.card, borderTopColor: color.line, height: 64 + insets.bottom, paddingTop: 8 },
      headerStyle: { backgroundColor: color.night }, headerTintColor: color.onDark, headerShadowVisible: false,
      headerTitle: translatedTitle, headerTitleStyle: { fontFamily: font.display, fontSize: 17 },
      sceneStyle: { backgroundColor: color.ground },
    }}>
      <Tabs.Screen name="overview" options={{ ...tab("Overview", "home"), title: d.club.name }} />
      <Tabs.Screen name="calendar" options={{ ...tab("Calendar", "calendar"), title: "Calendar" }} />
      <Tabs.Screen name="find" options={{ ...tab("Find", "search"), title: "Find a booking" }} />
      <Tabs.Screen name="more" options={{ ...tab("More", "info"), title: "More" }} />
    </Tabs>
  );
}

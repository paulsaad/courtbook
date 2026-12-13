import { Text, View } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBarStrip } from "../../components/StatusBarStrip";
import { Icon, type IconName } from "../../components/Icon";
import { color, font } from "../../lib/theme";
import { LAB } from "../../lib/visualLab";
import { useSession } from "../../lib/session";

/**
 * Five tabs, as on the website (approved 4 Dec): Home, Courts, Games, Bookings, Profile. Signed out: Home, Courts,
 * Games, Sign in (no Bookings). 64 pt bar; active label in cedar SemiBold, inactive Medium in muted, and a 28 × 3 pt
 * red indicator on the bar's top edge. The active tab is marked three ways, not by colour alone: heavier label,
 * heavier icon, and the red indicator (the one red element of the bar). Profile always opens Profile.
 */
const BAR_TOP_PADDING = 8;
function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ position: "absolute", top: -8 - BAR_TOP_PADDING, width: 28, height: 3, borderRadius: 2, backgroundColor: focused && LAB !== "B" ? color.red : "transparent" }} />
      <Icon name={LAB && focused ? (`${name}Fill` as IconName) : name} color={focused ? color.cedar : color.muted} strokeWidth={LAB ? 1.75 : focused ? 2.1 : 1.8} />
    </View>
  );
}

// Labels follow the phone's text size, but only up to 1.2×: beyond that the tab bar can't grow and
// the words were cut off (Android, text 1.6×). Icons and the red line still mark the active tab.
const tab = (title: string, icon: IconName) => ({
  title,
  tabBarLabel: ({ focused, color: c }: { focused: boolean; color: import("react-native").ColorValue }) => (
    <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, fontFamily: focused ? font.semibold : font.medium, color: c }}>{title}</Text>
  ),
  tabBarIcon: ({ focused }: { focused: boolean }) => <TabIcon name={icon} focused={focused} />,
});

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const session = useSession();
  const signedOut = session.status === "signed-out";
  // 5 Dec decision: the unread count is shown on the Home bell only, never on the Profile tab.
  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: color.cedar,
        tabBarInactiveTintColor: color.muted,
        tabBarStyle: { backgroundColor: color.card, borderTopColor: color.line, height: 64 + insets.bottom, paddingTop: BAR_TOP_PADDING },
        tabBarLabelStyle: { fontSize: 11, fontFamily: font.medium },
        tabBarAllowFontScaling: true,
        headerStyle: { backgroundColor: color.card },
        headerTitleStyle: { fontFamily: font.display, fontSize: 18 },
        headerTintColor: color.ink,
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: color.ground },
      }}
    >
      <Tabs.Screen name="index" options={{ ...tab("Home", "home"), headerShown: false }} />
      <Tabs.Screen name="courts" options={{ ...tab("Courts", "court"), headerShown: false }} />
      <Tabs.Screen name="games" options={{ ...tab("Games", "players"), headerShown: false }} />
      <Tabs.Screen name="bookings" options={{ ...tab("Bookings", "calendar"), headerShown: false, href: signedOut ? null : undefined }} />
      <Tabs.Screen name="profile" options={{
        ...tab(signedOut ? "Sign in" : "Profile", "person"),
        headerShown: false,
      }} />
    </Tabs>
    {/* Android: content scrolled on a tab page never passes under the clock (A20; plan §6) */}
    <StatusBarStrip top={insets.top} />
    </View>
  );
}

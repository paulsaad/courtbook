import { View } from "react-native";
import { PlainText as Text } from "../../components/Text";
import { translatedTitle } from "../../components/HeaderTitle";
import { isArabic, tabLabel, tr } from "../../lib/i18n";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBarStrip } from "../../components/StatusBarStrip";
import { Icon, type IconName } from "../../components/Icon";
import { color, font } from "../../lib/theme";
import { useSession } from "../../lib/session";
import { ProfileTabIcon } from "../../components/ProfileTabIcon";

/**
 * Five tabs, as on the website (approved 4 Dec): Home, Courts, Games, Bookings, Profile. Signed out: Home, Courts,
 * Games, Sign in (no Bookings). 64 pt bar. Direction A+ (amendment 4, Paul 13 Dec): the active tab is a filled emerald
 * icon with an emerald 600 label, inactive tabs a regular icon with a Medium label in ink3; NO red bar. Selection is
 * shown by shape (fill) and weight as well as colour. Profile always opens Profile.
 */
const BAR_TOP_PADDING = 8;
/**
 * WS7 (24 Dec): Arabic labels are drawn at 1.7× line height (Text.tsx ARABIC_LINE), 21 pt instead of 15 pt. The bar grows
 * by the difference and the label never shrinks, so the dots under ب and ي are not cut (seen at 384 pt).
 */
export const TAB_LABEL_LINE = isArabic ? 21 : 15;
export const TAB_BAR_HEIGHT = 64 + (TAB_LABEL_LINE - 15);
function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  return (
    <View style={{ alignItems: "center" }}>
      <Icon name={focused ? (`${name}Fill` as IconName) : name} color={focused ? color.cedar : color.ink3} size={25} />
    </View>
  );
}

// Labels follow the phone's text size, but only up to 1.2×: beyond that the tab bar can't grow and
// the words were cut off (Android, text 1.6×). The filled icon still marks the active tab.
const tab = (title: string, icon: IconName) => ({
  title,
  tabBarLabel: ({ focused, color: c }: { focused: boolean; color: import("react-native").ColorValue }) => (
    <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ fontSize: 12, lineHeight: TAB_LABEL_LINE, flexShrink: 0, fontFamily: focused ? font.semibold : font.medium, color: c }}>{tabLabel(title)}</Text>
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
        tabBarInactiveTintColor: color.ink3,
        tabBarStyle: { backgroundColor: color.card, borderTopColor: color.line, height: TAB_BAR_HEIGHT + insets.bottom, paddingTop: BAR_TOP_PADDING },
        tabBarLabelStyle: { fontSize: 12, fontFamily: font.medium },
        tabBarAllowFontScaling: true,
        headerStyle: { backgroundColor: color.card },
        headerTitle: translatedTitle, headerTitleStyle: { fontFamily: font.display, fontSize: 18 },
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
        // WS2 (Paul 23 Dec): the approved photo as a round avatar, the person icon otherwise (components/ProfileTabIcon)
        tabBarIcon: ({ focused }: { focused: boolean }) => <ProfileTabIcon focused={focused} />,
        headerShown: false,
      }} />
    </Tabs>
    {/* Android: content scrolled on a tab page never passes under the clock (A20; plan §6) */}
    <StatusBarStrip top={insets.top} />
    </View>
  );
}

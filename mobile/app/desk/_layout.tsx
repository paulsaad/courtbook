import { Stack } from "expo-router";
import { translatedTitle } from "../../components/HeaderTitle";
import { tr } from "../../lib/i18n";
import { DeskProvider } from "../../lib/desk/context";
import { color, font } from "../../lib/theme";

/**
 * Club mode (0.9.0 Track B): its own stack, mounted only when a person opens it, so the player app is unchanged. The
 * provider re-reads memberships from the server at entry; nothing here is reachable without one (app/desk/(ws)).
 * Emulator and screenshot builds (EXPO_PUBLIC_E2E=1) open the labelled sample club directly.
 */
export default function DeskLayout() {
  return (
    <DeskProvider forceSample={process.env.EXPO_PUBLIC_E2E === "1"}>
      <Stack screenOptions={{ headerStyle: { backgroundColor: color.card }, headerTitle: translatedTitle, headerTitleStyle: { fontFamily: font.display, fontSize: 18 }, headerTintColor: color.ink, headerShadowVisible: false, contentStyle: { backgroundColor: color.ground } }}>
        <Stack.Screen name="index" options={{ title: "Club workspace" }} />
        <Stack.Screen name="(ws)" options={{ headerShown: false }} />
        <Stack.Screen name="walk-in" options={{ title: "New booking", presentation: "modal" }} />
        <Stack.Screen name="booking/[id]" options={{ title: "Booking" }} />
        <Stack.Screen name="close" options={{ title: "Close a court", presentation: "modal" }} />
        <Stack.Screen name="closure" options={{ title: "Closure" }} />
        <Stack.Screen name="money" options={{ title: "Today's money" }} />
        <Stack.Screen name="reports" options={{ title: "Reports" }} />
        <Stack.Screen name="settings" options={{ title: "Club settings" }} />
        <Stack.Screen name="hours" options={{ title: "Hours & closures" }} />
        <Stack.Screen name="courts" options={{ title: "Courts" }} />
        <Stack.Screen name="prices" options={{ title: "Prices" }} />
        <Stack.Screen name="coaches" options={{ title: "Coaches" }} />
        <Stack.Screen name="club-info" options={{ title: "Club information" }} />
        <Stack.Screen name="staff-close" options={{ title: "Daily close by staff" }} />
        <Stack.Screen name="team" options={{ title: "Team" }} />
        <Stack.Screen name="join" options={{ title: "Join a club's team" }} />
      </Stack>
    </DeskProvider>
  );
}

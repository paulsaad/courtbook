import { useEffect, useState, useSyncExternalStore } from "react";
import { translatedTitle } from "../components/HeaderTitle";
import { tr } from "../lib/i18n";
import { View } from "react-native";
import { Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useFonts } from "expo-font";
import { FONTS } from "../lib/fonts";
import { StatusBar } from "expo-status-bar";
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider } from "../lib/session";
import { makeQueryClient, wireAppLifecycle } from "../lib/query";
import { trackPath } from "../lib/authRecovery";
import { OfflineBanner } from "../components/OfflineBanner";
import { PendingReservationWatcher } from "../components/PendingReservation";
import { SportsCatalogueLoader } from "../lib/sports";
import { ActivityRealtime } from "../lib/activityRealtime";
import { PushRoot } from "../lib/push/PushRoot";
import { AppleCredentialWatcher } from "../components/AppleCredentialWatcher";
import { TestFaultBanner } from "../components/TestFaultBanner";
import { ConnectionBlocked } from "../components/ConnectionBlocked";
import { connectionBlocked } from "../lib/supabase";
import { startCrashReporting, wrapRoot } from "../lib/crash";
import { color, font } from "../lib/theme";
import { AgeGate } from "../components/AgeGate";
import { DeletionGate } from "../components/DeletionGate";
import { WelcomeStep } from "../components/WelcomeStep";
import { IntroChoice } from "../components/IntroChoice";
import { useOnline } from "../lib/online";
import { currentFault, subscribeFault } from "../lib/testFaults";
import { WindowInsetsContext, screenInsets } from "../lib/insets";
import { useCovered } from "../lib/a11yCover";
import { useDirectionReady } from "../lib/direction";
import { installAlertTranslation } from "../lib/i18n/alert";

startCrashReporting();
wireAppLifecycle();
installAlertTranslation();

// A link straight to a screen (matchslot://club/…, matchslot://booking/…, from WhatsApp or a
// notification) opens it on top of the tabs, so Back goes to Home instead of leaving the app.
export const unstable_settings = { initialRouteName: "(tabs)" };
// Keep the splash screen up until the typefaces are ready, so no screen flashes in system fonts.
void SplashScreen.preventAutoHideAsync().catch(() => {});

/** Remembers where the person is, so an expired session can bring them back here after sign-in. */
function PathTracker() {
  const path = usePathname();
  useEffect(() => trackPath(path), [path]);
  return null;
}

/**
 * The phone's edges are handled here once (lib/insets.ts, A17 acceptance 2 Dec): every stacked screen stops above the
 * navigation bar, and the offline bar (top) and test-mode strip (bottom) take their place in the layout instead of
 * covering headers and buttons. The screens are told which edges those bars have already used.
 */
export function Shell() {
  const window = useSafeAreaInsets();
  const online = useOnline();
  const testStrip = useSyncExternalStore(subscribeFault, currentFault) !== "off";
  const inner = screenInsets(window, { offline: !online, testStrip });
  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      {/* One place decides the status bar (iPhone 11, 3 Dec: dark icons were barely visible on the dark offline bar).
          The root and the bar each had their own StatusBar, so which style won depended on which one mounted last. */}
      <StatusBar style={online ? "dark" : "light"} />
      <OfflineBanner />
      <WindowInsetsContext.Provider value={window}>
        <SafeAreaInsetsContext.Provider value={inner}>
          <View style={{ flex: 1 }} testID="screens">
            {/* Paul 28 Dec: an account pending deletion (or closed) sees only the pending-deletion screen; nothing below
                is mounted, so nothing else is read or sent for it (Main's draft 128) */}
            <DeletionGate>
            <BehindCover>
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: color.card },
                headerTintColor: color.ink,
                headerTitle: translatedTitle, headerTitleStyle: { fontFamily: font.display, fontSize: 18 },
                headerShadowVisible: false,
                // Back is the system chevron alone (iOS reads it as "Back"): the title gets the room,
                // and the button never names a screen the person may not have come from.
                headerBackButtonDisplayMode: "minimal",
                // every screen stops above the navigation bar (Android edge to edge; iOS home indicator)
                contentStyle: { backgroundColor: color.ground, paddingBottom: inner.bottom },
              }}
            >
              <Stack.Screen name="(tabs)" options={{ headerShown: false, contentStyle: { backgroundColor: color.ground } }} />
              <Stack.Screen name="sign-in" options={{ title: "", presentation: "modal" }} />   {/* the page's own heading says Sign in (review, 4 Dec) */}
              <Stack.Screen name="booking/[id]" options={{ title: "Booking" }} />
              <Stack.Screen name="pay/[id]" options={{ title: "Booking fee" }} />
              <Stack.Screen name="payment-return" options={{ title: "", headerShown: false }} />
              <Stack.Screen name="design-preview" options={{ title: "Component preview" }} />
              <Stack.Screen name="settings" options={{ title: "Settings" }} />
              <Stack.Screen name="club-coaching" options={{ title: "Club & coaching" }} />
              <Stack.Screen name="club/[id]" options={{ title: "" }} />
              <Stack.Screen name="games/post" options={{ title: "Post a game" }} />
              <Stack.Screen name="games/edit" options={{ title: "Edit game" }} />
              <Stack.Screen name="chat/[id]" options={{ title: "Chat" }} />
              <Stack.Screen name="game/[id]" options={{ title: "Game" }} />
              <Stack.Screen name="match/[id]" options={{ title: "Game" }} />
              <Stack.Screen name="activity" options={{ title: "Activity" }} />
              <Stack.Screen name="messages" options={{ title: "Messages" }} />
              <Stack.Screen name="coaches/index" options={{ title: "Coaches" }} />
              <Stack.Screen name="coaches/[id]" options={{ title: "Coach" }} />
              <Stack.Screen name="help" options={{ title: "Help & Feedback" }} />
              <Stack.Screen name="areas" options={{ title: "Where I play" }} />
              <Stack.Screen name="my-details" options={{ title: "Your details" }} />
              <Stack.Screen name="e2e-games" options={{ title: "" }} />
              <Stack.Screen name="register-club" options={{ title: "Register a club" }} />
              <Stack.Screen name="club-applications/index" options={{ title: "Club applications" }} />
              <Stack.Screen name="club-applications/[id]" options={{ title: "Application" }} />
              <Stack.Screen name="register-coach" options={{ title: "Become a coach" }} />
              <Stack.Screen name="coach-ws" options={{ headerShown: false }} />
              <Stack.Screen name="coach-lesson/[id]" options={{ title: "Lesson" }} />
              <Stack.Screen name="coach-lesson/edit" options={{ title: "Lesson" }} />
              <Stack.Screen name="lesson-chat/[id]" options={{ title: "Lesson chat" }} />
              <Stack.Screen name="coach-client/[id]" options={{ title: "Client" }} />
              <Stack.Screen name="my-lessons" options={{ title: "My lessons" }} />
              <Stack.Screen name="desk" options={{ headerShown: false }} />   {/* club mode (0.9.0 Track B): its own stack */}
            </Stack>
            </BehindCover>
            <WelcomeStep />
            <AgeGate />
            <IntroChoice />
            </DeletionGate>
          </View>
        </SafeAreaInsetsContext.Provider>
      </WindowInsetsContext.Provider>
      <TestFaultBanner />
    </View>
  );
}

function RootLayout() {
  const [queryClient] = useState(makeQueryClient);
  const [fontsLoaded, fontError] = useFonts(FONTS);
  // the screen direction is settled before anything is drawn (lib/direction.ts): at most one restart, splash kept up
  const directionReady = useDirectionReady();
  const ready = (fontsLoaded || fontError !== null) && directionReady;
  useEffect(() => {
    // A font that fails to load is not a reason to keep the app closed: it falls back to the
    // system font and carries on.
    if (ready) void SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;
  if (connectionBlocked) return <ConnectionBlocked message={connectionBlocked} />;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <PathTracker />
          <PendingReservationWatcher />
          <SportsCatalogueLoader />
          <ActivityRealtime />
          <PushRoot />
          <AppleCredentialWatcher />
          <Shell />
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

export default wrapRoot(RootLayout);

/** WS9 (13 Dec): while the age gate or the welcome step covers the app, the screens behind are hidden from screen readers
 *  on both platforms (Android needs importantForAccessibility; accessibilityViewIsModal is iOS only). */
function BehindCover({ children }: { children: React.ReactNode }) {
  const covered = useCovered();
  return (
    <View style={{ flex: 1 }} testID="behind-cover" importantForAccessibility={covered ? "no-hide-descendants" : "auto"} accessibilityElementsHidden={covered}>
      {children}
    </View>
  );
}

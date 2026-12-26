import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { ltr } from "../lib/i18n";
import { supabase } from "../lib/supabase";
import { signOutAllDevices, signOutThisDevice } from "../lib/signOut";
import { SIGN_OUT_ALL } from "@shared/signOutText";
import { useSession } from "../lib/session";
import { currentBuild } from "../lib/buildInfo";
import { installedVariant as appVariant } from "../lib/appIdentity";
import { TEST_BUILD } from "../lib/testBuild";
import { Button } from "../components/Button";
import { Segmented } from "../components/Segmented";
import { FAULT_LABEL, currentFault, faultRefusal, faultsAvailable, setFault, subscribeFault, type Fault } from "../lib/testFaults";
import { E2E_PROBES, crashNatively, sendPrivacyProbe, sendTestReport } from "../lib/crash";
import { useSafety } from "../lib/safety";
import { BlockedPlayers } from "../components/BlockedPlayers";
import { DeleteAccount } from "../components/DeleteAccount";
import { ConnectApple } from "../components/ConnectApple";
import { ConnectionLog } from "../components/ConnectionLog";
const PushDiagnosticsPanel: typeof import("../components/PushDiagnosticsPanel").PushDiagnosticsPanel | null = process.env.EXPO_PUBLIC_E2E === "1" ? require("../components/PushDiagnosticsPanel").PushDiagnosticsPanel : null;
import { KeyboardAware } from "../components/KeyboardAware";
import { LanguageChoice } from "../components/LanguageChoice";
import { MenuGroup, MenuRow } from "../components/MenuRow";
import { color, font, radius, space, text, MAX_FONT_SCALE, elevation } from "../lib/theme";
import { AlertText, PlainText as Text } from "../components/Text";
import { STAGING_APP_NAME } from "../lib/brand";
import { device } from "../lib/push/PushRoot";
import { connectivity } from "../lib/connectivityLive";
import { LEGAL_PAGES, openLegalPage } from "../lib/legal";
import { ClubEntry } from "../components/desk/ClubEntry";

/** O3 (plan §3.2): the one case where this phone cannot stop this account's notifications at once. */
export const OFFLINE_SIGN_OUT = "You're offline. Notifications for this account may still reach this phone until it's back online. Sign out anyway?";

/**
 * Profile → Settings (UX simplification, Paul 26 Dec). The account items that were stacked under Profile, moved here
 * unchanged: the sign-in address, language, Connect Apple (iPhone), blocked players, privacy policy and terms, sign out,
 * sign out of all devices, Delete account (its own heading, never hidden behind another menu; the warnings stay on its
 * confirmation steps) and About this app (Paul reads it to say which code he tested). Test tools in test builds only.
 * Works signed out too: language, legal pages, About.
 */
export default function Settings() {
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const build = [
    ...(appVariant === "staging" ? [{ label: "App", value: `${STAGING_APP_NAME} (test database)` }] : []),
    ...currentBuild(),
  ];
  const fault = useSyncExternalStore(subscribeFault, currentFault);
  const refusal = useSyncExternalStore(subscribeFault, faultRefusal);
  const [reportSent, setReportSent] = useState(false);
  const [probeSent, setProbeSent] = useState(false);
  const signedIn = session.status === "signed-in";
  const email = signedIn ? session.session.user.email ?? null : null;
  const safety = useSafety(signedIn);

  async function signOutNow() {
    setBusy(true);
    // O2 (plan §3.2): this phone's notifications for the account end first (bounded), then the sign-in
    await Promise.race([device.beforeSignOut(), new Promise((r) => setTimeout(r, 3_000))]);
    await signOutThisDevice(supabase.auth);
    setBusy(false);
  }
  function signOut() {
    if (!connectivity.reachableNow()) {
      Alert.alert("Sign out while offline?", OFFLINE_SIGN_OUT, [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out anyway", style: "destructive", onPress: () => void signOutNow() },
      ]);
      return;
    }
    void signOutNow();
  }
  const [allProblem, setAllProblem] = useState<string | null>(null);
  // follow-up 27 Nov: the "this phone was signed out" message stays on the signed-out screen; a new sign-in clears it
  useEffect(() => {
    if (session.status === "signed-in") setAllProblem((p) => (p === SIGN_OUT_ALL.thisDeviceEnded ? null : p));
  }, [session.status]);
  function signOutEverywhere() {
    setAllProblem(null);
    Alert.alert(SIGN_OUT_ALL.title, SIGN_OUT_ALL.body, [
      { text: SIGN_OUT_ALL.cancel, style: "cancel" },
      { text: SIGN_OUT_ALL.confirm, style: "destructive", onPress: async () => {
        setBusy(true);
        const r = await signOutAllDevices(supabase.auth);
        setBusy(false);
        if (!r.ok) setAllProblem(r.reason === "this_device_ended" ? SIGN_OUT_ALL.thisDeviceEnded : SIGN_OUT_ALL.failed);
      } },
    ]);
  }

  return (
    <KeyboardAware testID="settings-keyboard">
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="settings-page">
      {allProblem && !signedIn ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert" testID="profile-signout-all-problem">{allProblem}</AlertText> : null}

      {signedIn ? (
        <View style={styles.card} testID="settings-account">
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>Signed in as</Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.value} selectable testID="settings-email">{email ? ltr(email) : "your account"}</Text>
        </View>
      ) : null}

      {session.status !== "loading" ? <LanguageChoice /> : null}

      {signedIn ? (
        <>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section} accessibilityRole="header">Account and privacy</Text>
          <View style={styles.card}>
            <Button label={busy ? "Signing out…" : "Sign out"} variant="secondary" disabled={busy} onPress={signOut} testID="profile-signout" />
            <Button label={SIGN_OUT_ALL.button} variant="secondary" disabled={busy} onPress={signOutEverywhere} testID="profile-signout-all" />
            {allProblem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert">{allProblem}</AlertText> : null}
            {/* WS3 (Paul, 15 Dec): same component and rules (lib/appleLink.ts): iPhone only, hidden once Apple is connected */}
            <ConnectApple key={session.session.user.id} user={session.session.user} testID="profile-apple-link" />
          </View>
          {safety.available ? (
            <>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section}>Blocked players</Text>
              <BlockedPlayers />
            </>
          ) : null}
        </>
      ) : null}

      {/* WS7 (16 Dec): privacy policy and terms reachable in the app by everyone (store requirement) */}
      <MenuGroup title="Legal">
        {LEGAL_PAGES.filter((l) => l.key !== "delete-account").map((l) => (
          <MenuRow key={l.key} icon="info" label={l.label} onPress={() => void openLegalPage(l.url)} testID={`profile-legal-${l.key}`} />
        ))}
      </MenuGroup>

      {signedIn ? (
        <View testID="settings-delete">
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section} accessibilityRole="header">Delete account</Text>
          <DeleteAccount />
        </View>
      ) : null}

      {!signedIn && TEST_BUILD ? <View style={{ marginTop: space.lg }}><ClubEntry /></View> : null}

      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section}>About this app</Text>
      <View style={styles.card} testID="settings-about">
        {build.map((row) =>
          row.value.length > 24 ? (
            <View key={row.label} style={styles.stacked}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>{row.label}</Text>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.longValue} selectable numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{row.value}</Text>
            </View>
          ) : (
            <View key={row.label} style={styles.row}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>{row.label}</Text>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.rowValue} selectable>{row.value}</Text>
            </View>
          ),
        )}
      </View>

      {TEST_BUILD && (
        <>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section}>Test tools (test builds only)</Text>
          <View style={styles.card} testID="test-tools">
            {faultsAvailable() && (
              <>
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.value}>Lose the connection when reserving</Text>
                <Segmented
                  options={(["off", "answer-lost", "request-lost"] as Fault[]).map((k) => ({ key: k, label: FAULT_LABEL[k] }))}
                  value={fault}
                  onChange={(k) => { setFault(k); }}
                />
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>
                  Answer lost: the booking is really made, then the app acts as if the answer never arrived.{"\n"}
                  Request lost: nothing is sent; the app acts as if the request never left.{"\n"}
                  Only for test fixture accounts at test fixture clubs; anywhere else the reservation is sent normally.{"\n"}
                  While on, the app cannot check that reservation either. Closing the app turns this off.
                </Text>
                {refusal ? <Text maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="alert" style={styles.label} testID="fault-refusal">{refusal}</Text> : null}
              </>
            )}
            <ConnectionLog />
            <Button label={reportSent ? "Test report sent" : "Send a test crash report"} variant="secondary" onPress={() => { sendTestReport(); setReportSent(true); }} />
            {E2E_PROBES && (
              <>
                {/* Emulator test builds only (M5 crash privacy): synthetic personal data, which must not reach Sentry. */}
                <Button label={probeSent ? "Privacy probe sent" : "Send a privacy probe report"} variant="secondary" onPress={() => { sendPrivacyProbe(); setProbeSent(true); }} />
                <Button label="Crash the app (native test)" variant="secondary" onPress={crashNatively} />
                {PushDiagnosticsPanel && <PushDiagnosticsPanel me={signedIn ? session.session.user.id : null} />}
              </>
            )}
          </View>
        </>
      )}
      {TEST_BUILD && (
        <Pressable accessibilityRole="button" testID="design-preview-link" onPress={() => router.push("/design-preview")} style={styles.previewLink}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.previewText}>Component preview (test builds only)</Text>
        </Pressable>
      )}
      {TEST_BUILD && (
        // A13 prototype (Paul 26 Dec): reachable only here in test builds until the onboarding flow is approved
        <Pressable accessibilityRole="button" testID="get-started-link" onPress={() => router.push("/get-started")} style={styles.previewLink}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.previewText}>Onboarding prototype (test builds only)</Text>
        </Pressable>
      )}
    </ScrollView>
    </KeyboardAware>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, gap: space.md, paddingBottom: space.xxxl },
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md, ...elevation.card },
  section: { ...text.label, color: color.muted, marginTop: space.md },
  label: { ...text.caption, color: color.muted },
  value: { ...text.body, color: color.ink },
  row: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  problem: { ...text.caption, color: color.danger },
  previewLink: { minHeight: 48, justifyContent: "center", alignItems: "center" },
  previewText: { ...text.label, color: color.cedarDeep },
  stacked: { gap: 2 },
  longValue: { fontFamily: font.semibold, fontSize: 14, lineHeight: 19, color: color.ink, fontVariant: ["tabular-nums"] },
  rowValue: { ...text.label, color: color.ink, flexShrink: 1, textAlign: "right" },
});

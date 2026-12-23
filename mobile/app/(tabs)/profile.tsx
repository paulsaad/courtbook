import { LanguageChoice } from "../../components/LanguageChoice";
import { ltr, tr } from "../../lib/i18n";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "../../lib/supabase";
import { signOutAllDevices, signOutThisDevice } from "../../lib/signOut";
import { SIGN_OUT_ALL } from "@shared/signOutText";
import { useSession } from "../../lib/session";
import { currentBuild } from "../../lib/buildInfo";
import { useProfileName } from "../../lib/profile";
import { missingForBooking, useMyProfile } from "../../lib/myProfile";
import { useMyLevels } from "../../lib/games";
import { levelLabel } from "@shared/levels";
import { sportName } from "../../lib/days";
import { LevelSheet } from "../../components/LevelSheet";
import { ScreenTitle } from "../../components/ScreenTitle";
import { Chip } from "../../components/Chip";
import { installedVariant as appVariant } from "../../lib/appIdentity";
import { TEST_BUILD } from "../../lib/testBuild";
import { Button } from "../../components/Button";
import { Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { Segmented } from "../../components/Segmented";
import { Icon } from "../../components/Icon";
import { FAULT_LABEL, currentFault, faultRefusal, faultsAvailable, setFault, subscribeFault, type Fault } from "../../lib/testFaults";
import { E2E_PROBES, crashNatively, sendPrivacyProbe, sendTestReport } from "../../lib/crash";
import { useSafety } from "../../lib/safety";
import { BlockedPlayers } from "../../components/BlockedPlayers";
import { DeleteAccount } from "../../components/DeleteAccount";
import { ConnectApple } from "../../components/ConnectApple";
import { ConnectionLog } from "../../components/ConnectionLog";
// Emulator test builds only: the module is required behind a build-time constant written INLINE (an imported flag would
// not be folded by Metro), so release bundles never contain it
// (scripts/check-release-excludes.sh).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PushDiagnosticsPanel: typeof import("../../components/PushDiagnosticsPanel").PushDiagnosticsPanel | null = process.env.EXPO_PUBLIC_E2E === "1" ? require("../../components/PushDiagnosticsPanel").PushDiagnosticsPanel : null;
import { KeyboardAware } from "../../components/KeyboardAware";
import { ProfilePhotoHeader } from "../../components/ProfilePhoto";
import { color, font, radius, space, text, MAX_FONT_SCALE, TOUCH, elevation } from "../../lib/theme";
import { AlertText, PlainText as Text } from "../../components/Text";
import { useSportName } from "../../lib/sportNames";
import { STAGING_APP_NAME } from "../../lib/brand";
import { device } from "../../lib/push/PushRoot";
import { connectivity } from "../../lib/connectivityLive";
import { pushOn } from "../../lib/push/switch";
import { ClubEntry } from "../../components/desk/ClubEntry";
import { ClubOwnerEntry } from "../../components/ClubOwnerEntry";
import { CoachEntry } from "../../components/CoachEntry";
import { LEGAL_PAGES, openLegalPage } from "../../lib/legal";

/** O3 (plan §3.2): the one case where this phone cannot stop this account's notifications at once. */
export const OFFLINE_SIGN_OUT = "You're offline. Notifications for this account may still reach this phone until it's back online. Sign out anyway?";

/**
 * M1: account and About. About is what Paul reads to say exactly which code he tested — the update
 * ID matches what the Mobile update workflow printed.
 */
/** Profile → Activity: another way in, without a count (5 Dec decision: the Home bell is the only unread indicator). */
function ActivityLink() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr("Activity")} onPress={() => router.push("/activity")}
               style={({ pressed }) => [styles.card, styles.activity, pressed && { opacity: 0.85 }]} testID="profile-activity">
      <Icon name="bell" size={22} color={color.cedarDeep} />
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.activityText}>Activity</Text>
      <Icon name="chevronRight" size={20} color={color.muted} />
    </Pressable>
  );
}

export default function Profile() {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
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
  const name = useProfileName(session.status === "signed-in" ? session.session.user.id : null);
  const email = session.status === "signed-in" ? session.session.user.email ?? null : null;
  const shownName = name.data?.trim() || null;
  const safety = useSafety(session.status === "signed-in");
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const details = useMyProfile(userId);
  const levels = useMyLevels({ signedIn: !!userId });
  const [levelFor, setLevelFor] = useState<string | null>(null);
  const missing = details.data ? missingForBooking(details.data) : [];

  async function signOutNow() {
    setBusy(true);
    // 0.8.0 (O1): this phone stops receiving this account's notifications first (the forget, sent with the device
    // secret, no session needed; offline it is stored and sent on reconnect or at the next launch). Never waits long.
    await Promise.race([device.beforeSignOut(), new Promise((r) => setTimeout(r, 3_000))]);
    // The session provider empties the cache on every sign-out, however it happens.
    // F2: this phone only (lib/signOut.ts); account closure still signs out everywhere (lib/accountClosing.ts)
    await signOutThisDevice(supabase.auth);
    setBusy(false);
  }
  function signOut() {
    // O3: offline, the server cannot be told yet; say so, and let the person choose
    if (!connectivity.reachableNow()) {
      Alert.alert("Sign out while offline?", OFFLINE_SIGN_OUT, [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out anyway", style: "destructive", onPress: () => void signOutNow() },
      ]);
      return;
    }
    void signOutNow();
  }
  // F2 review S3: every device (Supabase global sign-out), after a confirmation; see shared/signOutText.ts
  const [allProblem, setAllProblem] = useState<string | null>(null);
  // the "already ended" message is for the signed-out screen; signing in again clears it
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
        // failed: this phone stays signed in; the others may be too (the server did not confirm)
        // this_device_ended: this phone is now signed out too (follow-up 27 Nov), and the message stays on screen
        if (!r.ok) setAllProblem(r.reason === "this_device_ended" ? SIGN_OUT_ALL.thisDeviceEnded : SIGN_OUT_ALL.failed);
      } },
    ]);
  }

  return (
    // Edge to edge, Android does not resize the window for the keyboard: without this the account-deletion code field
    // and its Confirm button, near the bottom of this page, sit behind the keyboard (same cause as the chat composer, 20
    // Nov, and the report sheets, A17 F1). "handled": a tap on Confirm while the keyboard is open presses it at once.
    <KeyboardAware testID="profile-keyboard">
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="profile-page">
      <ScreenTitle title={session.status === "signed-out" ? "Sign in" : "Profile"} />
      {session.status === "loading" ? (
        <Loading label="Checking sign-in" />
      ) : session.status === "signed-out" ? (
        <>
          {allProblem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert" testID="profile-signout-all-problem">{allProblem}</AlertText> : null}
          <SignInPrompt title="Your profile" body="Sign in to set your levels, see your activity and manage your account." />
        </>
      ) : (
        <>
        {/* The account card (approved 4 Dec, as the website's account menu): who is signed in, Edit profile and Sign out at the top. */}
        <View style={styles.account} testID="profile-account">
          <View style={styles.who}>
            <ProfilePhotoHeader key={session.session.user.id} userId={session.session.user.id} name={shownName ?? email} avatarStyle={styles.avatar} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.name} numberOfLines={2}>{shownName ?? "Signed in"}</Text>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.signedInAs} selectable>{email ? `Signed in as ${ltr(email)}` : "Signed in as your account"}</Text>
              {missing.includes("name") && details.data ? (
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.nameHint} testID="profile-name-hint">Add your name. Clubs see it on your bookings.</Text>
              ) : null}
            </View>
          </View>
          <View style={styles.accountActions}>
            <Pressable accessibilityRole="button" onPress={() => router.push("/my-details")} testID="profile-edit-details"
                       style={({ pressed }) => [styles.accountButton, styles.accountPrimary, pressed && { opacity: 0.85 }]}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.accountPrimaryText}>{missing.length ? "Add your details" : "Edit profile"}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={signOut} testID="profile-signout"
                       style={({ pressed }) => [styles.accountButton, styles.accountQuiet, pressed && { opacity: 0.85 }]}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.accountQuietText}>{busy ? "Signing out…" : "Sign out"}</Text>
            </Pressable>
          </View>
        </View>
        {/* P2 (5 Dec): the photo is in the header; the contact phone is in Edit profile. WS3 (Paul, 15 Dec): connecting
            Sign in with Apple is no longer a card here; it is under Account and privacy. */}
        </>
      )}
      {/* Paul 23 Dec: the language is easy to find before and after signing in, so it sits right under the sign-in
          prompt or the account card, in the same place in both states (it was below the sports and the links). */}
      {session.status !== "loading" ? <LanguageChoice style={{ marginTop: space.lg }} /> : null}
      {userId ? (
        <>
          {/* 17 Dec (acceptance): the club entries at the top of Profile, so an approved owner finds the workspace at once */}
          <View style={{ marginTop: space.lg, gap: space.md }}><ClubEntry /><ClubOwnerEntry /><CoachEntry /></View>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section}>Sports and levels</Text>
          <View style={styles.card} testID="profile-levels">
            {details.data && details.data.sports.length > 0 ? (
              <View style={styles.levelChips}>
                {/* P3: alphabetical by the catalogue's display name, like every other sport list */}
                {[...details.data.sports].sort((x, y) => sportLabel(x).localeCompare(sportLabel(y), "en", { sensitivity: "base" })).map((sp) => (
                  <Chip key={sp} label={`${tr(sportLabel(sp))} · ${tr(levels.data?.[sp] != null ? levelLabel(levels.data[sp]) : "Set your level")}`}
                        onPress={() => setLevelFor(sp)} testID={`level-chip-${sp}`} />
                ))}
              </View>
            ) : !details.data && (details.isError || details.fetchStatus === "paused") ? (
              // WS9/WS12 (8 Dec): a failed or offline-paused read is not "no sports" — say it could not be read
              // (my-details re-reads before editing)
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label} testID="profile-levels-unread">Couldn't load your sports just now. Check your connection.</Text>
            ) : !details.data ? (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label} testID="profile-levels-loading">Loading your sports…</Text>
            ) : (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>Add the sports you play, then a level for each. Optional. It helps you find games that suit you.</Text>
            )}
            {/* P3 (device test, 5 Dec): an outlined button, not plain text, so it reads as something to tap */}
            <Button label={details.data?.sports.length ? "Change sports" : !details.data ? "Open sports" : "Add sports"} variant="secondary" onPress={() => router.push("/my-details")} testID="profile-sports" />
          </View>
          <LevelSheet sport={levelFor} sportName={levelFor ? sportLabel(levelFor) : ""} current={levelFor ? levels.data?.[levelFor] ?? null : null} onClose={() => setLevelFor(null)} />
        </>
      ) : null}
      {session.status === "signed-in" ? <ActivityLink /> : null}
      {session.status === "signed-in" ? (
        <Pressable accessibilityRole="button" accessibilityLabel={tr("Where I play")} onPress={() => router.push("/areas")}
                   style={({ pressed }) => [styles.card, styles.activity, pressed && { opacity: 0.85 }]} testID="profile-areas">
          <Icon name="pin" size={22} color={color.cedarDeep} />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.activityText}>Where I play</Text>
          <Icon name="chevronRight" size={20} color={color.muted} />
        </Pressable>
      ) : null}
      {session.status === "signed-in" && pushOn() ? (
        <Pressable accessibilityRole="button" accessibilityLabel={tr("Notifications")} onPress={() => router.push("/notifications")}
                   style={({ pressed }) => [styles.card, styles.activity, pressed && { opacity: 0.85 }]} testID="profile-notifications">
          <Icon name="bell" size={22} color={color.cedarDeep} />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.activityText}>Notifications</Text>
          <Icon name="chevronRight" size={20} color={color.muted} />
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={tr("Help & Feedback")} onPress={() => router.push("/help")}
                 style={({ pressed }) => [styles.card, styles.activity, pressed && { opacity: 0.85 }]} testID="profile-help">
        <Icon name="info" size={22} color={color.cedarDeep} />
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.activityText}>Help & Feedback</Text>
        <Icon name="chevronRight" size={20} color={color.muted} />
      </Pressable>
      {/* WS7 (16 Dec): privacy policy and terms reachable in the app by everyone, not only at sign-in (store requirement) */}
      <View style={styles.legal}>
        {LEGAL_PAGES.filter((l) => l.key !== "delete-account").map((l) => (
          <Button key={l.key} label={l.label} variant="quiet" onPress={() => void openLegalPage(l.url)} testID={`profile-legal-${l.key}`} />
        ))}
      </View>
      {session.status === "signed-in" ? (
        <>
          {/* Account and privacy: signing out everywhere, blocked players and deleting the account. */}
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section} accessibilityRole="header">Account and privacy</Text>
          <View style={styles.card}>
            <Button label={SIGN_OUT_ALL.button} variant="secondary" disabled={busy} onPress={signOutEverywhere} testID="profile-signout-all" />
            {allProblem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert">{allProblem}</AlertText> : null}
            {/* WS3 (Paul, 15 Dec): moved from the top of Profile. Same component and rules (lib/appleLink.ts): iPhone only,
                hidden once Apple is connected; the link only ever adds Apple to the signed-in account. */}
            <ConnectApple key={session.session.user.id} user={session.session.user} testID="profile-apple-link" />
          </View>
          {safety.available ? (
            <>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section}>Blocked players</Text>
              <BlockedPlayers />
            </>
          ) : null}
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section}>Delete account</Text>
          <DeleteAccount />
        </>
      ) : null}

      {session.status !== "signed-in" && TEST_BUILD ? <View style={{ marginTop: space.lg }}><ClubEntry /></View> : null}
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section}>About this app</Text>
      <View style={styles.card}>
        {build.map((row) =>
          row.value.length > 24 ? (
            // A long value (the update ID) gets its own line, kept on one line, so it can be read
            // and compared at a glance rather than broken with a character left over.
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
            <Button
              label={reportSent ? "Test report sent" : "Send a test crash report"}
              variant="secondary"
              onPress={() => { sendTestReport(); setReportSent(true); }}
            />
            {E2E_PROBES && (
              <>
                {/* Emulator test builds only (M5 crash privacy): synthetic personal data, which must not reach Sentry. */}
                <Button
                  label={probeSent ? "Privacy probe sent" : "Send a privacy probe report"}
                  variant="secondary"
                  onPress={() => { sendPrivacyProbe(); setProbeSent(true); }}
                />
                <Button label="Crash the app (native test)" variant="secondary" onPress={crashNatively} />
                {PushDiagnosticsPanel && <PushDiagnosticsPanel me={session.status === "signed-in" ? session.session.user.id : null} />}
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
    </ScrollView>
    </KeyboardAware>
  );
}

const styles = StyleSheet.create({
  legal: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.sm, marginTop: space.sm },
  who: { flexDirection: "row", alignItems: "center", gap: space.md },
  // Direction A+ (Paul, 13 Dec): the account card is a white card (was dark emerald); initials on the emerald tint
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },
  account: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.lg, ...elevation.card },
  nameHint: { fontFamily: font.regular, fontSize: 14, lineHeight: 19, color: color.warnInk, marginTop: 2 },
  signedInAs: { fontFamily: font.regular, fontSize: 14, lineHeight: 19, color: color.muted },
  accountActions: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  accountButton: { flexGrow: 1, flexBasis: 130, minHeight: 48, borderRadius: radius.button, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg, paddingVertical: 6 },   // WS7: a two-line Arabic label grows the button, never clipped
  accountPrimary: { backgroundColor: color.cedar },
  accountPrimaryText: { fontFamily: font.medium, fontSize: 16, textAlign: "center", color: color.onDark },
  // Sign out: an outlined button in the error colour (amendment 3: the brand red is no longer an outline)
  accountQuiet: { borderWidth: 1.5, borderColor: color.danger, backgroundColor: color.card },
  accountQuietText: { fontFamily: font.medium, fontSize: 16, textAlign: "center", color: color.danger },
  initials: { fontFamily: font.display, fontSize: 22, color: color.cedarDeep },
  name: { fontFamily: font.display, fontSize: 22, lineHeight: 27, color: color.ink },
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, paddingTop: 0, gap: space.md, paddingBottom: space.xxxl },
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md, ...elevation.card },
  section: { ...text.label, color: color.muted, marginTop: space.md },
  label: { ...text.caption, color: color.muted },
  value: { ...text.body, color: color.ink },
  row: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  detailRows: { gap: 2 },
  missing: { ...text.body, color: color.warnInk },
  problem: { ...text.caption, color: color.danger },
  levelChips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  previewLink: { minHeight: 48, justifyContent: "center", alignItems: "center" },
  activity: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 8 },
  activityText: { ...text.label, flex: 1, color: color.ink, fontSize: 16 },
  previewText: { ...text.label, color: color.cedarDeep },
  stacked: { gap: 2 },
  longValue: { fontFamily: font.semibold, fontSize: 14, lineHeight: 19, color: color.ink, fontVariant: ["tabular-nums"] },
  rowValue: { ...text.label, color: color.ink, flexShrink: 1, textAlign: "right" },
});

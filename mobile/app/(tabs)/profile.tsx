import { LanguageChoice } from "../../components/LanguageChoice";
import { isArabic, tr } from "../../lib/i18n";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useSession } from "../../lib/session";
import { useProfileName } from "../../lib/profile";
import { missingForBooking, useMyProfile } from "../../lib/myProfile";
import { useMyLevels } from "../../lib/games";
import { levelLabel } from "@shared/levels";
import { LevelSheet } from "../../components/LevelSheet";
import { ScreenTitle } from "../../components/ScreenTitle";
import { SportMark } from "../../components/SportMark";
import { Button } from "../../components/Button";
import { Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { KeyboardAware } from "../../components/KeyboardAware";
import { ProfilePhotoHeader } from "../../components/ProfilePhoto";
import { MenuGroup, MenuRow } from "../../components/MenuRow";
import { Icon } from "../../components/Icon";
import { color, font, radius, space, text, MAX_FONT_SCALE, elevation } from "../../lib/theme";
import { PlainText as Text } from "../../components/Text";
import { hasLevels, useSportName } from "../../lib/sportNames";
import { pushOn } from "../../lib/push/switch";
import { ClubEntry } from "../../components/desk/ClubEntry";
import { CoachEntry } from "../../components/CoachEntry";
export { OFFLINE_SIGN_OUT } from "../settings";
import { SignOutRow } from "../../components/SignOutRow";

/**
 * Profile (UX simplification, Paul 26 Dec): a personal account screen. The photo, name and Edit profile; an approved
 * coach's or club staff's workspace when there is one; sports and levels; one list (Where I play, Activity,
 * Notifications where push is supported, Club & coaching, Help & Feedback, Settings), the language and Sign out at the
 * bottom (Paul, 29 Dec). Sign out everywhere, Apple, blocked players, legal pages, Delete account and About moved to Settings (app/settings.tsx);
 * club registration and coaching applications to Club & coaching (app/club-coaching.tsx). Nothing was removed.
 */

/** Profile shows three sports, then "Show all sports" when there are five or more (four show in full). */
const PROFILE_SPORTS_FIRST = 3;

export default function Profile() {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const session = useSession();
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const name = useProfileName(userId);
  const email = session.status === "signed-in" ? session.session.user.email ?? null : null;
  const shownName = name.data?.trim() || null;
  const details = useMyProfile(userId);
  const levels = useMyLevels({ signedIn: !!userId });
  const [levelFor, setLevelFor] = useState<string | null>(null);
  const [allSports, setAllSports] = useState(false);
  const missing = details.data ? missingForBooking(details.data) : [];

  return (
    <KeyboardAware testID="profile-keyboard">
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="profile-page">
      <ScreenTitle title={session.status === "signed-out" ? "Sign in" : "Profile"} />
      {session.status === "loading" ? (
        <Loading label="Checking sign-in" />
      ) : session.status === "signed-out" ? (
        <SignInPrompt title="Your profile" body="Sign in to set your levels, see your activity and manage your account." />
      ) : (
        <View style={styles.account} testID="profile-account">
          <View style={styles.who}>
            <ProfilePhotoHeader key={session.session.user.id} userId={session.session.user.id} name={shownName ?? email} avatarStyle={styles.avatar} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.name} numberOfLines={2}>{shownName ?? "Signed in"}</Text>
              {missing.includes("name") && details.data ? (
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.nameHint} testID="profile-name-hint">Add your name. Clubs see it on your bookings.</Text>
              ) : null}
            </View>
          </View>
          <Button label={missing.length ? "Add your details" : "Edit profile"} onPress={() => router.push("/my-details")} testID="profile-edit-details" />
        </View>
      )}

      {/* Paul 23 Dec: the language is easy to find before and after signing in, right under the sign-in prompt or the
          account card, in the same place in both states */}
      {session.status !== "loading" ? <LanguageChoice style={{ marginTop: space.lg }} /> : null}
      {userId ? (
        <>
          {/* the workspace of an approved coach or of club staff, at the top so it is found at once (17 Dec) */}
          <View style={{ gap: space.md }}><ClubEntry /><CoachEntry workspaceOnly /></View>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.section} accessibilityRole="header">Sports and levels</Text>
          <View style={styles.card} testID="profile-levels">
            {details.data && details.data.sports.length > 0 ? (
              <View style={styles.levelRows}>
                {/* P3: alphabetical by the catalogue's display name, like every other sport list. UX 26 Dec: one row per
                    sport (mark, name, level), tap to set the level; the label read aloud is the same sentence as before */}
                {/* Paul 26 Dec: a long list shows three, then "Show all sports" (in place) */}
                {(() => { const all = [...details.data.sports].sort((x, y) => sportLabel(x).localeCompare(sportLabel(y), isArabic ? "ar" : "en", { sensitivity: "base" }));
                  return allSports || all.length <= PROFILE_SPORTS_FIRST + 1 ? all : all.slice(0, PROFILE_SPORTS_FIRST); })().map((sp, i) => {
                  const lvl = levels.data?.[sp] != null ? levelLabel(levels.data[sp]) : null;
                  // Paul A14 (27 Dec night): an activity without levels (catalogue has_levels = false, e.g. personal
                  // training, yoga) is listed without a level and opens no level sheet; a stored level is kept, not shown
                  if (!hasLevels(sp)) return (
                    <View key={sp} accessible accessibilityLabel={tr(sportLabel(sp))} testID={`level-chip-${sp}`} style={[styles.levelRow, i > 0 && styles.levelDivider]}>
                      <View style={styles.levelMark}><SportMark sport={sp} size={22} /></View>
                      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.levelSport}>{sportLabel(sp)}</Text>
                    </View>
                  );
                  return (
                    <Pressable key={sp} accessibilityRole="button" accessibilityLabel={`${tr(sportLabel(sp))} · ${tr(lvl ?? "Set your level")}`}
                      onPress={() => setLevelFor(sp)} testID={`level-chip-${sp}`}
                      style={({ pressed }) => [styles.levelRow, i > 0 && styles.levelDivider, pressed && { backgroundColor: color.pressed }]}>
                      <View style={styles.levelMark}><SportMark sport={sp} size={22} /></View>
                      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.levelSport}>{sportLabel(sp)}</Text>
                      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.levelValue, lvl == null && { color: color.cedarDeep }]}>{lvl ?? "Set your level"}</Text>
                    </Pressable>
                  );
                })}
                {!allSports && details.data.sports.length > PROFILE_SPORTS_FIRST + 1 ? (
                  <Pressable accessibilityRole="button" onPress={() => setAllSports(true)} testID="profile-sports-all"
                    style={({ pressed }) => [styles.levelRow, styles.levelDivider, pressed && { backgroundColor: color.pressed }]}>
                    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.levelSport, { color: color.cedar }]}>{`Show all sports (${details.data.sports.length})`}</Text>
                    <Icon name="chevronDown" size={18} color={color.cedar} />
                  </Pressable>
                ) : null}
              </View>
            ) : !details.data && (details.isError || details.fetchStatus === "paused") ? (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label} testID="profile-levels-unread">Couldn't load your sports just now. Check your connection.</Text>
            ) : !details.data ? (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label} testID="profile-levels-loading">Loading your sports…</Text>
            ) : (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>Add the sports you play. Optional.</Text>
            )}
            <Button label={details.data?.sports.length ? "Change sports" : !details.data ? "Open sports" : "Add sports"} variant="secondary" onPress={() => router.push("/my-details")} testID="profile-sports" />
          </View>
          <LevelSheet sport={levelFor} sportName={levelFor ? sportLabel(levelFor) : ""} current={levelFor ? levels.data?.[levelFor] ?? null : null} onClose={() => setLevelFor(null)} />
        </>
      ) : null}

      {session.status !== "loading" ? (
        <MenuGroup testID="profile-menu">
          {userId ? <MenuRow icon="pin" label="Where I play" onPress={() => router.push("/areas")} testID="profile-areas" /> : null}
          {/* Activity without a count (5 Dec decision: the Home bell is the only unread indicator) */}
          {userId ? <MenuRow icon="bell" label="Activity" onPress={() => router.push("/activity")} testID="profile-activity" /> : null}
          {userId && pushOn() ? <MenuRow icon="phoneAlerts" label="Notifications" onPress={() => router.push("/notifications")} testID="profile-notifications" /> : null}
          {userId ? <MenuRow icon="court" label="Club & coaching" a11yLabel={tr("Club & coaching. Register a club, coach, my lessons")} onPress={() => router.push("/club-coaching")} testID="profile-club-coaching" /> : null}
          <MenuRow icon="help" label="Help & Feedback" onPress={() => router.push("/help")} testID="profile-help" />
          <MenuRow icon="settings" label="Settings" a11yLabel={tr("Settings. Account, privacy, delete account")} onPress={() => router.push("/settings")} testID="profile-settings" />
        </MenuGroup>
      ) : null}

      {/* Paul, 29 Dec: Sign out in one tap, its own row at the bottom of Profile (moved from Settings) */}
      {userId ? <SignOutRow /> : null}

    </ScrollView>
    </KeyboardAware>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },
  account: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.lg, ...elevation.card },
  nameHint: { fontFamily: font.regular, fontSize: 14, lineHeight: 19, color: color.warnInk, marginTop: 2 },
  name: { fontFamily: font.display, fontSize: 22, lineHeight: 27, color: color.ink },
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, paddingTop: 0, gap: space.md, paddingBottom: space.xxxl },
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md, ...elevation.card },
  section: { ...text.label, color: color.muted, marginTop: space.md },
  label: { ...text.caption, color: color.muted },
  levelRows: { marginHorizontal: -space.lg, marginTop: -space.sm },
  levelRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52, paddingHorizontal: space.lg, paddingVertical: space.sm },
  levelDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  levelMark: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },
  // the name takes the free space, so the level sits at the far edge in either reading direction (no left/right)
  levelSport: { fontFamily: font.medium, fontSize: 16, lineHeight: 22, color: color.ink, flex: 1 },
  levelValue: { fontFamily: font.regular, fontSize: 15, lineHeight: 20, color: color.muted, flexShrink: 1, maxWidth: "60%" },
});

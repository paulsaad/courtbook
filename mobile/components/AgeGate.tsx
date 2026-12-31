import { useState } from "react";
import { useCoverShown } from "../lib/a11yCover";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { Button } from "./Button";
import { supabase } from "../lib/supabase";
import { signOutThisDevice } from "../lib/signOut";
import { useSession } from "../lib/session";
import { useAgeState, useConfirmAge } from "../lib/age";
import { color, font, space, text, MAX_FONT_SCALE } from "../lib/theme";
import { AlertText, PlainText as Text } from "./Text";
import { APP_NAME } from "../lib/brand";
import { DeleteAccount } from "./DeleteAccount";
import { BrandLogo } from "./Brand";

/**
 * Full-screen question over the whole app for a signed-in person who has not confirmed they are 18 or over (0080).
 * Signed-out browsing is unaffected. "No" records nothing: the person is told the account can't be used yet and can sign out
 * (this phone only, as every ordinary sign-out: F2).
 */
export function AgeGate() {
  const session = useSession();
  const state = useAgeState(session.status === "signed-in");
  if (session.status !== "signed-in" || state !== "needed") return null;
  // Keyed by the account: an answer in progress, an error or the deletion view never carry over to another account.
  return <AgeQuestion key={session.session.user.id} email={session.session.user.email ?? null} />;
}

/**
 * The age question, in the brand's own presentation (review, 4 Dec): the approved logo, one clear question, the two
 * answers, and always Sign out and Delete my account. The question and its effect are unchanged (age policy under
 * separate review); the wording no longer describes MatchSlot as an adults-only platform.
 */
function AgeQuestion({ email }: { email: string | null }) {
  const confirm = useConfirmAge();
  const [under, setUnder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const signOut = () => void signOutThisDevice(supabase.auth);

  return (
    <View style={styles.cover} accessibilityViewIsModal testID="age-gate">
      <CoverShown />
      {/* Deletion from here asks for an email code or password: the cover is lifted by padding so the field and its
          button stay above the keyboard (edge to edge, Android does not resize; overnight review 5 Dec). */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" testID="age-gate-keyboard">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.top}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.who} numberOfLines={1}>{email ?? "Signed in"}</Text>
          <Button label="Sign out" variant="quiet" onPress={signOut} testID="age-signout-top" />
        </View>
        {deleting ? (
          // Account deletion stays reachable before the age question is answered (review, 4 Dec): the Profile flow.
          <View style={styles.box} testID="age-delete">
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header">Delete your account</Text>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>This removes your {APP_NAME} account and your personal data. You can do it without answering the question first.</Text>
            <DeleteAccount />
            <Button label="Back" variant="secondary" onPress={() => setDeleting(false)} testID="age-delete-back" />
          </View>
        ) : (
          <View style={styles.box}>
            <BrandLogo size={176} />
            {under ? (
              <>
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header">You can&apos;t use this account yet</Text>
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>Booking courts, joining games and chatting are open to people aged 18 and over for now.</Text>
                <Button label="Sign out" variant="primary" onPress={signOut} testID="age-signout" />
                <Button label="I answered by mistake" variant="secondary" onPress={() => setUnder(false)} testID="age-back" />
              </>
            ) : (
              <>
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header">Are you 18 or over?</Text>
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>
                  We ask once and keep only your answer and when you gave it, never your date of birth.
                </Text>
                <Button label="Yes, I am 18 or over" busy={busy} testID="age-yes" onPress={async () => {
                  setBusy(true); setProblem(null);
                  const p = await confirm();
                  setBusy(false); setProblem(p);
                }} />
                <Button label="No, I am under 18" variant="secondary" disabled={busy} onPress={() => setUnder(true)} testID="age-no" />
                {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert">{problem}</AlertText> : null}
              </>
            )}
            <Button label="Delete my account" variant="danger" disabled={busy} onPress={() => setDeleting(true)} testID="age-delete-account" />
          </View>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.ground, zIndex: 100 },
  content: { padding: space.xl, paddingTop: space.xxxl + space.lg, gap: space.lg, flexGrow: 1 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  who: { ...text.caption, color: color.muted, flexShrink: 1 },
  box: { gap: space.md },
  title: { fontFamily: font.semibold, fontSize: 28, lineHeight: 34, color: color.ink, textAlign: "center" },
  body: { ...text.body, color: color.muted, textAlign: "center" },
  problem: { ...text.caption, color: color.danger },
});

/** Registers the cover while it is on screen (lib/a11yCover): the app behind it is hidden from TalkBack too. */
function CoverShown() { useCoverShown(); return null; }

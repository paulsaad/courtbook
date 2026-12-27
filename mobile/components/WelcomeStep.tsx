import { tr } from "../lib/i18n";
import { useState } from "react";
import { useCoverShown } from "../lib/a11yCover";
import { ScrollView, StyleSheet, View } from "react-native";
import { TextInput } from "./TextInput";
import { Text, AlertText } from "./Text";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { BrandLogo } from "./Brand";
import { KeyboardAware } from "./KeyboardAware";
import { supabase } from "../lib/supabase";
import { signOutThisDevice } from "../lib/signOut";
import { useSession } from "../lib/session";
import { useAgeState } from "../lib/age";
import { saveProblem, useMyProfile, useSaveDetails } from "../lib/myProfile";
import { useSports } from "../lib/sports";
import { useWelcomeDone } from "../lib/welcome";
import { router } from "expo-router";
/** On in this onboarding proposal (outside C2 until Paul approves the flow for a release, A17). */
export const GET_STARTED_AFTER_WELCOME = true;
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH } from "../lib/theme";

/**
 * The optional profile step (approved 4 Dec), over the app once per account on this phone, after the 18+ question, for
 * someone with no name yet. Clearly optional: "Skip for now" is a full button beside "Save and continue", and browsing
 * never waits on it. Sign out stays reachable. The sports are the active catalogue's.
 */
export function WelcomeStep() {
  const session = useSession();
  if (session.status !== "signed-in") return null;
  // Keyed by the account: a typed name, chosen sports or an error never carry over to another account (review, 4 Dec).
  return <WelcomeForm key={session.session.user.id} userId={session.session.user.id} email={session.session.user.email ?? null} />;
}

function WelcomeForm({ userId, email }: { userId: string; email: string | null }) {
  const signedIn = true;
  const age = useAgeState(signedIn);
  const profile = useMyProfile(userId);
  const { done, finish } = useWelcomeDone(userId);
  const save = useSaveDetails(userId);
  const sports = useSports();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  if (age !== "confirmed" || done !== false || !profile.data || profile.data.name) return null;

  const saveAndContinue = async () => {
    setProblem(null);
    const patch = { ...(name.trim() ? { name: name.trim() } : {}), ...(picked.length ? { sports: picked } : {}) };
    if (Object.keys(patch).length === 0) { void finish(); return; }
    // Paul A17 (27 Dec night): a new account that saved its profile is offered the Layout B choices once (optional,
    // "Not now" closes it). "Skip for now" goes straight to the app. Existing accounts never see this step.
    try { await save.mutateAsync(patch); void finish(); if (GET_STARTED_AFTER_WELCOME) router.push("/get-started"); } catch (e) { setProblem(saveProblem(e)); }
  };

  return (
    <View style={styles.cover} accessibilityViewIsModal testID="welcome-step">
      <CoverShown />
      <KeyboardAware>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.top}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} variant="caption" style={{ flexShrink: 1 }}>{email ?? "Signed in"}</Text>
            <Button label="Sign out" variant="quiet" onPress={() => void signOutThisDevice(supabase.auth)} testID="welcome-signout" />
          </View>
          <BrandLogo size={176} />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header">
            Your profile <Text style={styles.optional}>(optional)</Text>
          </Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>
            Skip it and start browsing now. A name is only needed when you join, post or chat, and you can add everything later in Profile.
          </Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>Your name</Text>
          <TextInput value={name} onChangeText={setName} placeholder={tr("First name or nickname")} placeholderTextColor={color.booked} style={styles.input}
                     accessibilityLabel={tr("Your name, optional")} autoComplete="name" textContentType="name" maxLength={60} testID="welcome-name" />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} variant="caption">Clubs see it on your bookings; players see it in games.</Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.label}>What do you play? <Text style={styles.optional}>Optional</Text></Text>
          <View style={styles.chips}>
            {sports.map((s) => (
              <Chip key={s.code} label={s.name} selected={picked.includes(s.code)} testID={`welcome-sport-${s.code}`}
                    onPress={() => setPicked((p) => (p.includes(s.code) ? p.filter((c) => c !== s.code) : [...p, s.code]))} />
            ))}
          </View>
          {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ color: color.danger }} accessibilityRole="alert">{problem}</AlertText> : null}
          <View style={styles.actions}>
            <Button label="Save and continue" busy={save.isPending} onPress={() => void saveAndContinue()} testID="welcome-save" />
            <Button label="Skip for now" variant="secondary" disabled={save.isPending} onPress={() => void finish()} testID="welcome-skip" />
          </View>
        </ScrollView>
      </KeyboardAware>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.ground, zIndex: 90 },
  content: { padding: space.xl, paddingTop: space.xxxl + space.lg, gap: space.md },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  title: { fontFamily: font.semibold, fontSize: 28, lineHeight: 34, color: color.ink },
  optional: { fontFamily: font.medium, color: color.muted },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: color.muted },
  label: { fontFamily: font.semibold, fontSize: 15, color: color.ink, marginTop: space.sm },
  input: { borderWidth: 1, borderColor: color.line2, backgroundColor: color.card, borderRadius: radius.md, paddingHorizontal: 16, minHeight: TOUCH + 4, fontFamily: font.regular, fontSize: 16, color: color.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  actions: { gap: space.md, marginTop: space.lg },
});

/** Registers the cover while it is on screen (lib/a11yCover): the app behind it is hidden from TalkBack too. */
function CoverShown() { useCoverShown(); return null; }

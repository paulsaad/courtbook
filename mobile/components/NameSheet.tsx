import { tr } from "../lib/i18n";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { TextInput } from "./TextInput";
import { Text, AlertText } from "./Text";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { saveProblem, useMyProfile, useSaveDetails } from "../lib/myProfile";
import { useWindowInsets } from "../lib/insets";
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH } from "../lib/theme";

export type NamePurpose = "join" | "post" | "chat";
const ACTION: Record<NamePurpose, { title: string; then: string }> = {
  join: { title: "Add your name to join", then: "Then tap Join or Ask to join again." },
  post: { title: "Add your name to post a game", then: "Then tap Post game again." },
  chat: { title: "Add your name to chat", then: "Then send your message again." },
};

/**
 * The name rule (decision D/F, website and app): a name is the only thing needed before joining, posting or chatting.
 * Browsing never asks. `check(purpose)` returns true when the action may go ahead; otherwise it opens this sheet and
 * returns false. Saving the name closes the sheet and returns to the screen: the action is NOT performed for the player
 * (Paul, 4 Dec), who taps it again. The server does not enforce the name, so an action never goes ahead while the
 * profile is unknown: still loading, the sheet says it is checking; a failed read says so with Try again (review, 4 Dec).
 */
export function useNameGate(userId: string | null): { check: (p: NamePurpose) => boolean; sheet: ReactNode } {
  const profile = useMyProfile(userId);
  const [purpose, setPurpose] = useState<NamePurpose | null>(null);
  const known = !!profile.data;
  const hasName = known && !!profile.data!.name?.trim();
  const check = useCallback((p: NamePurpose) => {
    if (hasName) return true;
    setPurpose(p);   // no name, or not known yet: never go ahead
    return false;
  }, [hasName]);
  // Once the name turns out to be there (a late read), the sheet closes; the player taps the action again.
  useEffect(() => { if (hasName) setPurpose(null); }, [hasName]);
  const status: SheetStatus = known ? "ask" : profile.isError ? "failed" : "checking";
  const sheet = purpose && userId && !hasName
    ? <NameSheet key={userId} userId={userId} purpose={purpose} status={status} onRetry={() => void profile.refetch()} onClose={() => setPurpose(null)} />
    : null;
  return { check, sheet };
}

type SheetStatus = "ask" | "checking" | "failed";

function NameSheet({ userId, purpose, status, onRetry, onClose }: { userId: string; purpose: NamePurpose; status: SheetStatus; onRetry: () => void; onClose: () => void }) {
  const insets = useWindowInsets();
  const save = useSaveDetails(userId);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => { if (!save.isPending) onClose(); };
  const submit = async () => {
    setProblem(null);
    try { await save.mutateAsync({ name: name.trim() }); onClose(); } catch (e) { setProblem(saveProblem(e)); }
  };
  return (
    <Modal visible animationType="slide" transparent onRequestClose={close}>
      {/* The field opens the keyboard at once. A modal is its own window and the app draws edge to edge, so neither
          Android nor iOS moves it for the keyboard: the sheet is lifted by padding and scrolls, so the field and Save
          stay above the keyboard (same as SafetySheets, A17 28 Nov; overnight review 5 Dec). */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" testID="name-sheet-keyboard">
      <Pressable style={styles.scrim} onPress={close} accessibilityRole="button" accessibilityLabel={tr("Close")} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} testID="name-sheet">
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
        <View style={styles.head}>
          <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{ACTION[purpose].title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Close")} onPress={close} style={styles.close}><Icon name="close" size={22} /></Pressable>
        </View>
        {status === "checking" ? (
          <Text variant="secondary" accessibilityLiveRegion="polite" testID="name-sheet-checking">Checking your profile…</Text>
        ) : status === "failed" ? (
          <>
            <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ color: color.danger }} accessibilityRole="alert" testID="name-sheet-failed">Couldn&apos;t check your profile. Check your connection and try again.</AlertText>
            <Button label="Try again" onPress={onRetry} testID="name-sheet-retry" />
            <Button label="Not now" variant="quiet" onPress={onClose} testID="name-sheet-cancel" />
          </>
        ) : null}
        {status === "ask" ? (
        <>
        <Text variant="secondary">Other players see your name when you join, post or chat. That&apos;s all we need: no level or photo.</Text>
        <TextInput value={name} onChangeText={setName} placeholder={tr("First name or nickname")} placeholderTextColor={color.booked} maxLength={60}
                   style={styles.input} accessibilityLabel={tr("Your name")} autoComplete="name" textContentType="name" autoFocus testID="name-sheet-input" />
        {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ color: color.danger }} accessibilityRole="alert">{problem}</AlertText> : null}
        <Button label="Save name" busy={save.isPending} disabled={!name.trim()} onPress={() => void submit()} testID="name-sheet-save" />
        <Button label="Not now" variant="quiet" disabled={save.isPending} onPress={close} testID="name-sheet-cancel" />
        <Text variant="caption" style={{ textAlign: "center" }}>{`After saving you return to this screen. ${ACTION[purpose].then}`}</Text>
        </>
        ) : null}
        </ScrollView>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { backgroundColor: color.ground, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.xl, maxHeight: "90%" },
  body: { gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  input: { borderWidth: 1, borderColor: color.cedar, backgroundColor: color.card, borderRadius: radius.md, paddingHorizontal: 16, minHeight: TOUCH + 4, fontFamily: font.regular, fontSize: 16, color: color.ink },
});

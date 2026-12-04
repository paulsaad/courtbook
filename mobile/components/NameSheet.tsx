import { useCallback, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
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
 * (Paul, 4 Dec), who taps it again. A profile still loading never blocks (the server decides).
 */
export function useNameGate(userId: string | null): { check: (p: NamePurpose) => boolean; sheet: ReactNode } {
  const profile = useMyProfile(userId);
  const [purpose, setPurpose] = useState<NamePurpose | null>(null);
  const missing = !!profile.data && !profile.data.name?.trim();
  const check = useCallback((p: NamePurpose) => {
    if (!missing) return true;
    setPurpose(p);
    return false;
  }, [missing]);
  const sheet = purpose && userId ? <NameSheet key={userId} userId={userId} purpose={purpose} onClose={() => setPurpose(null)} /> : null;
  return { check, sheet };
}

function NameSheet({ userId, purpose, onClose }: { userId: string; purpose: NamePurpose; onClose: () => void }) {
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
      <Pressable style={styles.scrim} onPress={close} accessibilityRole="button" accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} testID="name-sheet">
        <View style={styles.head}>
          <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{ACTION[purpose].title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={styles.close}><Icon name="close" size={22} /></Pressable>
        </View>
        <Text variant="secondary">Other players see your name when you join, post or chat. That&apos;s all we need: no level or photo.</Text>
        <TextInput value={name} onChangeText={setName} placeholder="First name or nickname" placeholderTextColor={color.booked} maxLength={60}
                   style={styles.input} accessibilityLabel="Your name" autoComplete="name" textContentType="name" autoFocus testID="name-sheet-input" />
        {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ color: color.danger }} accessibilityRole="alert">{problem}</AlertText> : null}
        <Button label="Save name" busy={save.isPending} disabled={!name.trim()} onPress={() => void submit()} testID="name-sheet-save" />
        <Button label="Not now" variant="quiet" disabled={save.isPending} onPress={close} testID="name-sheet-cancel" />
        <Text variant="caption" style={{ textAlign: "center" }}>{`After saving you return to this screen. ${ACTION[purpose].then}`}</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { backgroundColor: color.ground, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: space.xl, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  input: { borderWidth: 1, borderColor: color.cedar, backgroundColor: color.card, borderRadius: radius.md, paddingHorizontal: 16, minHeight: TOUCH + 4, fontFamily: font.regular, fontSize: 16, color: color.ink },
});

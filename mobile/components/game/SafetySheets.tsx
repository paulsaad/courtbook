import { tr } from "../../lib/i18n";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { TextInput } from "../TextInput";
import { useWindowInsets } from "../../lib/insets";
import { Text } from "../Text";
import { Icon } from "../Icon";
import { Button } from "../Button";
import { ChoiceRow } from "./GameFields";
import { COMMUNITY_RULES, COMMUNITY_RULES_TITLE, FEEDBACK_MAX, FEEDBACK_TEXT, FEEDBACK_THANKS, type FeedbackKind, REPORT_BLOCK_OFFER, REPORT_DANGER, REPORT_NOTE_MAX, REPORT_REASONS, REPORT_THANKS, type ReportReason, type ReportChoice } from "../../lib/safety";
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH } from "../../lib/theme";

// "already in together": blocking changes no game you share now; an organiser can still remove the player (A17, 2 Dec)
export const BLOCK_EXPLAINED = "You won't see their messages or games, and they can't join yours. Games you're already in together don't change. They aren't told. You can unblock them in Profile.";

/** The one confirmation before blocking, wherever the block starts (chat, a report, Help & Feedback). */
export function confirmBlock(name: string | null, onBlock: () => void) {
  Alert.alert(`Block ${name ?? "this player"}?`, BLOCK_EXPLAINED, [
    { text: "Cancel", style: "cancel" },
    { text: "Block", style: "destructive", onPress: onBlock },
  ]);
}

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const insets = useWindowInsets();   // a Modal: its own window, over the bars
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* A17, 28 Nov: the keyboard covered the sheet. A modal is its own window and the app draws edge to edge, so
          Android does not resize it for the keyboard: the sheet is lifted by padding instead (as KeyboardAware does for
          screens), and its scrolling body keeps the text field and the send button reachable above the keyboard. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" testID="sheet-keyboard">
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr("Close")} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]}>
        <View style={styles.head}>
          <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Close")} onPress={onClose} style={styles.close}><Icon name="close" size={22} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">{children}</ScrollView>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Report (UX §4.6): a reason, an optional note, "Send report". After sending: the thanks sentence,
 * the emergency line for "Threat or danger", and — for a message or a player — the offer to block.
 * No response time is promised.
 */
export function ReportSheet({ visible, what, onSend, onBlock, onClose, reasons = REPORT_REASONS }: {
  visible: boolean; what: string; onSend: (reason: ReportChoice, note: string) => Promise<string | null>;
  /** B3: a player report also offers "Inappropriate profile photo" (PLAYER_REPORT_REASONS) */
  reasons?: { key: ReportChoice; label: string }[];
  onBlock?: () => void; onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportChoice | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => { setReason(null); setNote(""); setSent(false); setProblem(null); onClose(); };
  const send = async () => {
    if (!reason || busy) return;
    setBusy(true); setProblem(null);
    const p = await onSend(reason, note);
    setBusy(false);
    if (p) setProblem(p); else setSent(true);
  };
  return (
    <Sheet visible={visible} title={sent ? "Report sent" : `Report ${what}`} onClose={close}>
      {sent ? (
        <>
          <Text variant="body" accessibilityLiveRegion="polite">{REPORT_THANKS}{onBlock ? ` ${REPORT_BLOCK_OFFER}` : ""}</Text>
          {reason === "danger" ? <Text variant="strong">{REPORT_DANGER}</Text> : null}
          {onBlock ? <Button label="Block this player" variant="secondary" onPress={() => { onBlock(); close(); }} /> : null}
          <Button label="Done" variant="quiet" onPress={close} />
        </>
      ) : (
        <>
          {reasons.map((r) => <ChoiceRow key={r.key} title={r.label} selected={reason === r.key} onPress={() => setReason(r.key)} testID={`reason-${r.key}`} />)}
          <TextInput
            value={note} onChangeText={(t) => setNote(t.slice(0, REPORT_NOTE_MAX))} placeholder={tr("Anything else we should know (optional)")}
            placeholderTextColor={color.booked} multiline maxLength={REPORT_NOTE_MAX} maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={styles.note} accessibilityLabel={tr("Note for the report")}
          />
          {problem ? <Text style={{ color: color.danger }} accessibilityRole="alert">{problem}</Text> : null}
          <Button label="Send report" busy={busy} disabled={!reason} onPress={() => void send()} testID="report-send" />
        </>
      )}
    </Sheet>
  );
}

/** Community rules, once, before the first message (UX §4.6). */
export function RulesSheet({ visible, onAgree, onClose }: { visible: boolean; onAgree: () => Promise<string | null>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Sheet visible={visible} title={COMMUNITY_RULES_TITLE} onClose={onClose}>
      {COMMUNITY_RULES.map((r, i) => (
        <View key={i} style={styles.rule}>
          <Text style={styles.ruleNumber}>{i + 1}</Text>
          <Text variant="body" style={{ flex: 1 }}>{r}</Text>
        </View>
      ))}
      {problem ? <Text style={{ color: color.danger }} accessibilityRole="alert">{problem}</Text> : null}
      <Button label="I agree" busy={busy} onPress={async () => { setBusy(true); const p = await onAgree(); setBusy(false); if (p) setProblem(p); }} testID="rules-agree" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(15,21,18,0.35)" },
  sheet: { backgroundColor: color.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: "85%" },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.xl, paddingTop: space.lg },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginRight: -space.md },
  body: { padding: space.xl, gap: space.md },
  note: {
    minHeight: 80, textAlignVertical: "top", backgroundColor: color.ground, borderRadius: radius.md, padding: space.md,
    fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: color.ink,
  },
  rule: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  ruleNumber: { fontFamily: font.score, fontSize: 22, lineHeight: 24, color: color.cedarDeep, minWidth: 18 },
});

/** Help & Feedback: an app problem or a suggestion, one text box, private to the CourtBook team. */
export function FeedbackSheet({ kind, onSend, onClose }: { kind: FeedbackKind | null; onSend: (kind: FeedbackKind, text: string) => Promise<string | null>; onClose: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => { setText(""); setSent(false); setProblem(null); onClose(); };
  const t = FEEDBACK_TEXT[kind ?? "app_problem"];
  const send = async () => {
    if (!kind || busy || !text.trim()) return;
    setBusy(true); setProblem(null);
    const p = await onSend(kind, text);
    setBusy(false);
    if (p) setProblem(p); else setSent(true);
  };
  return (
    <Sheet visible={!!kind} title={sent ? "Sent" : t.title} onClose={close}>
      {sent ? (
        <>
          <Text variant="body" accessibilityLiveRegion="polite">{FEEDBACK_THANKS}</Text>
          <Button label="Done" variant="quiet" onPress={close} />
        </>
      ) : (
        <>
          <Text variant="secondary">{t.prompt}</Text>
          <TextInput
            value={text} onChangeText={(v) => setText(v.slice(0, FEEDBACK_MAX))} multiline maxLength={FEEDBACK_MAX}
            maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.note, { minHeight: 120 }]} accessibilityLabel={t.title} testID="feedback-text"
          />
          {text.length >= FEEDBACK_MAX - 100 ? <Text variant="caption" accessibilityLiveRegion="polite">{text.length}/{FEEDBACK_MAX}</Text> : null}
          {problem ? <Text style={{ color: color.danger }} accessibilityRole="alert">{problem}</Text> : null}
          <Button label="Send" busy={busy} disabled={!text.trim()} onPress={() => void send()} testID="feedback-send" />
        </>
      )}
    </Sheet>
  );
}

import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ltr, tr } from "../lib/i18n";
import { Button } from "./Button";
import { TextInput } from "./TextInput";
import { AlertText, PlainText as Text } from "./Text";
import { color, font, radius, space, text, MAX_FONT_SCALE } from "../lib/theme";
import {
  CODE_LENGTH, CODE_LIFETIME_S, DELETION_CODE_TEXT as T, RESEND_AFTER_S, cleanCode, closeWithCode, mmss, requestDeletionCode,
  type CloseOutcome, type CodeDeps,
} from "../lib/deletionCode";

/**
 * WS9: the dedicated deletion-code step (lib/deletionCode.ts). Shown after the person confirmed "Delete my account" and
 * the server sent the code. One code entry, a countdown, "Send a new code" after RESEND_AFTER_S, the irreversible
 * warning next to the button, and "Keep my account" (closes the step; the unused code expires by itself).
 *
 * Single flight: while a close or a resend is running, both buttons are disabled; a second tap does nothing.
 * Left (unmounted) mid-request: answers are ignored, except a close's own outcome, which the parent always receives.
 */
export function DeletionCodeStep({ userId, email, deps, onOutcome, onCancel, now = () => Date.now(), expiresAt = null, retryAfterS = null }: {
  userId: string;
  email: string | null;
  /** From the server's answer when it gives them (lib/deletionCode.ts timing); else the app's defaults. */
  expiresAt?: number | null;
  retryAfterS?: number | null;
  deps: CodeDeps;
  /** Every close outcome, including "unknown" (the parent re-reads the account's state) and "closed". */
  onOutcome: (o: CloseOutcome) => void;
  onCancel: () => void;
  /** Tests: the clock. */
  now?: () => number;
}) {
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState(() => now());
  const [lifeS, setLifeS] = useState(() => (expiresAt ? Math.round((expiresAt - now()) / 1000) : CODE_LIFETIME_S));
  const [waitS, setWaitS] = useState(() => retryAfterS ?? RESEND_AFTER_S);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<"close" | "resend" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [needNew, setNeedNew] = useState(false);
  const alive = useRef(true);
  const running = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  void tick;

  const age = Math.floor((now() - sentAt) / 1000);
  const left = lifeS - age;
  const expired = left <= 0;
  const waitResend = Math.max(0, waitS - age);

  const confirm = async () => {
    if (running.current || expired || needNew) return;
    running.current = true; setBusy("close"); setProblem(null); setInfo(null);
    try {
      const o = await closeWithCode(deps, userId, code, () => alive.current);
      if (o.kind === "aborted") return;
      if (o.kind === "wrong") { if (alive.current) { setProblem(o.message); setCode(""); } return; }
      if (o.kind === "need_new_code") { if (alive.current) { setProblem(o.message); setNeedNew(true); setCode(""); } return; }
      if (o.kind === "refused" && alive.current) setProblem(o.message);
      onOutcome(o);
    } finally { running.current = false; if (alive.current) setBusy(null); }
  };
  const resend = async () => {
    if (running.current || waitResend > 0) return;
    running.current = true; setBusy("resend"); setProblem(null); setInfo(null);
    try {
      const r = await requestDeletionCode(deps, userId, () => alive.current);
      if (!alive.current || r.kind === "aborted") return;
      if (r.kind === "sent") {
        const t = now();
        setSentAt(t); setLifeS(r.expiresAt ? Math.round((r.expiresAt - t) / 1000) : CODE_LIFETIME_S); setWaitS(r.retryAfterS ?? RESEND_AFTER_S);
        setNeedNew(false); setCode(""); setInfo(T.resent);
      }
      else if (r.kind === "refused") setProblem(r.message);
      else setProblem(T.unavailable);
    } finally { running.current = false; if (alive.current) setBusy(null); }
  };

  return (
    <View style={{ gap: space.md }} testID="deletion-code-step">
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body} testID="deletion-code-sent" noTranslate={!!email}>{email ? tr(T.sentTo).replace("{0}", ltr(email)) : T.sentToYou}</Text>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.muted}>{T.sentHint}</Text>
      <TextInput value={code} onChangeText={(v) => setCode(cleanCode(v))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
        maxLength={CODE_LENGTH + 2} editable={!busy && !expired && !needNew} accessibilityLabel={tr(T.label)} placeholder="••••••" placeholderTextColor={color.muted}
        style={styles.input} testID="deletion-code-input" maxFontSizeMultiplier={MAX_FONT_SCALE} />
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={expired ? styles.problem : styles.muted} testID="deletion-code-expiry" accessibilityLiveRegion="polite">
        {expired ? T.expired : T.expiresIn.replace("{0}", mmss(left))}
      </Text>
      <View style={styles.warning} testID="deletion-code-warning" accessible accessibilityRole="text">
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.warningTitle}>{T.warningTitle}</Text>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{T.warning}</Text>
      </View>
      <Button label={T.confirm} variant="dangerSolid" busy={busy === "close"} disabled={!!busy || expired || needNew || code.length !== CODE_LENGTH} onPress={confirm} testID="deletion-code-confirm" />
      <Button label={T.resend} variant="secondary" busy={busy === "resend"} disabled={!!busy || waitResend > 0} onPress={resend} testID="deletion-code-resend" />
      {waitResend > 0 ? <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.muted} testID="deletion-code-resend-wait">{T.resendIn.replace("{0}", mmss(waitResend))}</Text> : null}
      <Button label={T.cancel} variant="quiet" disabled={busy === "close"} onPress={onCancel} testID="deletion-code-cancel" />
      {info ? <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.muted} testID="deletion-code-info">{info}</Text> : null}
      {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert" testID="deletion-code-problem">{problem}</AlertText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { ...text.body, color: color.ink },
  muted: { ...text.caption, color: color.muted },
  problem: { ...text.caption, color: color.danger },
  warning: { borderWidth: 1, borderColor: color.danger, borderRadius: radius.md, padding: space.md, gap: space.xs },
  warningTitle: { fontFamily: font.semibold, fontSize: 16, color: color.danger },
  input: { minHeight: 52, borderWidth: 1, borderColor: color.line2, borderRadius: radius.md, paddingHorizontal: space.md, fontFamily: font.semibold, fontSize: 22, letterSpacing: 6, textAlign: "center", color: color.ink, backgroundColor: color.card },
});

import { tr } from "../../lib/i18n";
import type { ReactNode } from "react";
import { StyleSheet, View, type TextInputProps } from "react-native";
import { TextInput } from "../TextInput";
import { AlertText, Text } from "../Text";
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH } from "../../lib/theme";
import type { Done } from "../../lib/desk/manage";

/** Small form parts for the club-management screens (16 Dec): one look with Hours & closures. */
export function Field({ label, hint, ...p }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label" maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
      {hint ? <Text variant="caption">{hint}</Text> : null}
      <TextInput accessibilityLabel={tr(label)} placeholderTextColor={color.muted} style={[st.input, p.multiline && st.multi]} maxFontSizeMultiplier={MAX_FONT_SCALE} {...p} />
    </View>
  );
}
export function TimeField({ label, value, onChange, testID }: { label: string; value: string; onChange: (v: string) => void; testID?: string }) {
  return <TextInput value={value} onChangeText={(t) => onChange(t.replace(/[^\d:]/g, "").slice(0, 5))} placeholder={tr("HH:MM")} accessibilityLabel={tr(label)}
    keyboardType="numbers-and-punctuation" style={st.time} placeholderTextColor={color.muted} maxLength={5} testID={testID} />;
}
/** The answer of the last save, in words: what the server said, or that it was saved. */
export function Outcome({ done, testID }: { done: Done | null; testID?: string }) {
  if (!done) return null;
  return done.ok
    ? <Text variant="caption" style={{ color: color.cedarDeep }} testID={testID}>Saved.</Text>
    : <AlertText accessibilityRole="alert" style={{ color: color.danger }} testID={testID}>{done.text}</AlertText>;
}
export function Group({ children }: { children: ReactNode }) { return <View style={st.group}>{children}</View>; }

const st = StyleSheet.create({
  input: { minHeight: TOUCH, borderWidth: 1, borderColor: color.line2, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink },
  multi: { minHeight: TOUCH * 2, paddingTop: space.sm, textAlignVertical: "top" },
  time: { minHeight: TOUCH, width: 76, borderWidth: 1, borderColor: color.line2, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.sm, fontFamily: font.regular, fontSize: 16, color: color.ink, textAlign: "center" },
  group: { gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: color.card },
});

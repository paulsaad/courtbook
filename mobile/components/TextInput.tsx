import { forwardRef, type ElementRef } from "react";
import { StyleSheet, TextInput as RNTextInput, type TextInputProps, type TextStyle } from "react-native";
import { isArabic } from "../lib/i18n";
import { font } from "../lib/theme";
import { arabicStyle } from "./Text";

/**
 * Every text box in the app (Paul 23 Dec: the Arabic face in the remaining text-entry fields; Inter in English, where
 * boxes drew in the phone's font). The family follows the box's weight, as for text.
 * Arabic: typed text starts at the right like the labels above it. Boxes for addresses, phone numbers, codes and
 * numbers keep their content left to right (writingDirection; the characters themselves are Latin and digits), still
 * aligned with the labels. A box that sets its own alignment keeps it. Multi-line boxes get the Arabic line height;
 * single-line boxes don't, because a line height on an Android single-line box moves the text and the cursor.
 * Screens import TextInput from here, never from react-native (__tests__/arabicTypography.test.ts).
 */
const ROLE: Record<string, "regular" | "medium" | "semibold" | "bold"> = { "500": "medium", "600": "semibold", "700": "bold", bold: "bold" };
const LTR_KEYBOARDS = new Set(["email-address", "phone-pad", "number-pad", "decimal-pad", "numeric", "url"]);

export function inputFace(props: Pick<TextInputProps, "style" | "keyboardType" | "multiline" | "inputMode">): TextStyle {
  const f = StyleSheet.flatten(props.style) ?? {};
  const face: TextStyle = f.fontFamily ? {} : { fontFamily: font[ROLE[String(f.fontWeight ?? "400")] ?? "regular"], fontWeight: "normal" };
  if (!isArabic) return face;
  const ltr = LTR_KEYBOARDS.has(String(props.keyboardType ?? "")) || ["email", "tel", "numeric", "decimal", "url"].includes(String(props.inputMode ?? ""));
  return {
    ...face,
    letterSpacing: 0,
    ...(f.textAlign ? null : { textAlign: "right" as const }),
    writingDirection: ltr ? "ltr" : "rtl",
    ...(props.multiline ? { lineHeight: arabicStyle(props.style as TextStyle).lineHeight } : null),
  };
}

export const TextInput = forwardRef<ElementRef<typeof RNTextInput>, TextInputProps>(function TextInput(props, ref) {
  return <RNTextInput ref={ref} {...props} style={[props.style, inputFace(props)]} />;
});
// eslint-disable-next-line @typescript-eslint/no-redeclare
export type TextInput = ElementRef<typeof RNTextInput>;

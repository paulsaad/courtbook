import { useState } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "./Text";
import { color, latinFont, radius, space } from "../lib/theme";
import { LANG, LANGUAGE_CHOICE, type Lang } from "../lib/i18n";
import { switchLanguage } from "../lib/i18n/switch";
import { alertAsWritten } from "../lib/i18n/alert";

/**
 * Profile → Language (Paul, 21 Dec). Each language is written in itself, so it can be found from either one. Choosing
 * the other language asks once, stores the choice, and restarts the app in that language and direction. "English" is
 * always drawn in Inter (Paul 23 Dec: Inter for English).
 */
const OPTIONS: { lang: Lang; name: string; restart: string; go: string; cancel: string }[] = [
  { lang: "en", name: "English", restart: "MatchSlot will restart in English.", go: "Restart", cancel: "Cancel" },
  { lang: "ar", name: "العربية", restart: "سيُعاد تشغيل MatchSlot باللغة العربية.", go: "إعادة التشغيل", cancel: "إلغاء" },
];

export function LanguageChoice({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const [failed, setFailed] = useState(false);
  if (!LANGUAGE_CHOICE) return null;   // release control: lib/i18n arabicOffered
  const choose = (o: (typeof OPTIONS)[number]) => {
    if (o.lang === LANG) return;
    // the question is asked in the language being chosen: the person picked it because they read it
    alertAsWritten(o.name, o.restart, [
      { text: o.cancel, style: "cancel" },
      { text: o.go, onPress: () => { void switchLanguage(o.lang).then((r) => setFailed(r === "not-saved")); } },
    ]);
  };
  return (
    <View style={[styles.card, style]} testID="profile-language">
      <Text variant="eyebrow">Language</Text>
      <View style={styles.row} accessibilityRole="radiogroup">
        {OPTIONS.map((o) => {
          const on = o.lang === LANG;
          return (
            <Pressable key={o.lang} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => choose(o)}
              style={[styles.option, on && styles.on]} testID={`language-${o.lang}`}>
              <Text noTranslate variant={on ? "strong" : "body"} style={[on ? { color: color.card } : null, o.lang === "en" ? { fontFamily: on ? latinFont.semibold : latinFont.regular } : null]}>{o.name}</Text>
            </Pressable>
          );
        })}
      </View>
      {failed ? <Text variant="caption" accessibilityRole="alert" style={{ color: color.danger }} testID="language-not-saved">The language could not be saved on this phone. Nothing changed.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.lg, padding: space.md, gap: space.sm },
  row: { flexDirection: "row", gap: space.sm },
  option: { flex: 1, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, alignItems: "center", justifyContent: "center" },
  on: { backgroundColor: color.cedarDeep, borderColor: color.cedarDeep },
});

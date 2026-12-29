import { StyleSheet, View } from "react-native";
import { PlainText as Text } from "./Text";
import { color, font, space } from "../lib/theme";
import { APP_NAME } from "../lib/brand";

/** Shown instead of the whole app when this build was given the wrong database. */
export function ConnectionBlocked({ message }: { message: string }) {
  return (
    <View style={styles.page} accessibilityRole="alert">
      <Text style={styles.title}>{APP_NAME} can't connect</Text>
      <Text style={styles.body}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "center", padding: space.xxl, gap: space.md, backgroundColor: color.ground },
  title: { fontFamily: font.display, fontSize: 24, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 23, color: color.ink },
});

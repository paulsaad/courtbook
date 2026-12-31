import { StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Button } from "./Button";
import { PUSH_ENABLE_LABEL, PUSH_EXPLAIN_BODY, PUSH_EXPLAIN_TITLE, PUSH_LATER_LABEL } from "../lib/push/texts";
import { color, radius, space, elevation } from "../lib/theme";

/** The card itself, with no conditions and no effects: shown by PushExplainer, and by the test-build component preview. */
export function PushExplainerCard({ onEnable, onLater }: { onEnable: () => void; onLater: () => void }) {
  return (
    <View style={styles.card} testID="push-explainer" accessibilityRole="summary">
      <Text variant="strong">{PUSH_EXPLAIN_TITLE}</Text>
      <Text variant="body">{PUSH_EXPLAIN_BODY}</Text>
      <Button label={PUSH_ENABLE_LABEL} onPress={onEnable} />
      <Button label={PUSH_LATER_LABEL} variant="secondary" onPress={onLater} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.md, gap: space.md, ...elevation.card },   // as Profile → Notifications
});

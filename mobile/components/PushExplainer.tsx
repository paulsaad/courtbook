import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Button } from "./Button";
import { PUSH_ENABLE_LABEL, PUSH_EXPLAIN_BODY, PUSH_EXPLAIN_TITLE, PUSH_LATER_LABEL, askForPushAtMoment, dismissPushExplainer, pushExplainerDue } from "../lib/push/prompt";
import { color, radius, space, elevation } from "../lib/theme";

/**
 * 13 Dec: the one card before the system's notification question, at a meaningful moment (lib/push/prompt.ts). Renders
 * nothing unless push is on and the phone has not answered yet; after either button it goes away.
 */
export function PushExplainer({ when }: { when: boolean }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    let live = true;
    if (when) void pushExplainerDue().then((d) => { if (live) setDue(d); });
    return () => { live = false; };
  }, [when]);
  if (!when || !due) return null;
  return (
    <View style={styles.card} testID="push-explainer" accessibilityRole="summary">
      <Text variant="strong">{PUSH_EXPLAIN_TITLE}</Text>
      <Text variant="body">{PUSH_EXPLAIN_BODY}</Text>
      <Button label={PUSH_ENABLE_LABEL} onPress={() => { setDue(false); void askForPushAtMoment(); }} />
      <Button label={PUSH_LATER_LABEL} variant="secondary" onPress={() => { setDue(false); void dismissPushExplainer(); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.md, gap: space.md, ...elevation.card },   // as Profile → Notifications
});

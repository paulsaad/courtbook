import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "./Button";
import { afterBlockChange, unblockPlayer, useBlockedPlayers } from "../lib/safety";
import { color, radius, space, text, MAX_FONT_SCALE, elevation } from "../lib/theme";
import { AlertText, PlainText as Text } from "./Text";

/**
 * Profile → Blocked players (M3-S; UX §4.6 "Block": "You can unblock them in Profile"). Only the
 * blocker's own list (my_blocked_players). Unblocking asks first, then the board and games refresh.
 */
export function BlockedPlayers() {
  const q = useBlockedPlayers(true);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const unblock = (id: string, name: string | null) => Alert.alert(`Unblock ${name ?? "this player"}?`,
    "You'll see their messages and games again, and they can ask to join yours. They aren't told.", [
      { text: "Cancel", style: "cancel" },
      { text: "Unblock", onPress: async () => {
        setBusy(id); setProblem(null);
        const f = await unblockPlayer(id);
        setBusy(null);
        if (f) setProblem(f.message); else afterBlockChange(qc);
      } },
    ]);

  return (
    <View style={styles.card} testID="blocked-players">
      {q.isLoading ? <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.muted}>Loading…</Text>
        // only a first load that failed: a failed refresh keeps the list (and its Unblock buttons) on screen
        : q.isError && !q.data ? <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.muted}>Couldn't load the list. Pull down to try again later.</Text>
        : (q.data ?? []).length === 0 ? <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.muted}>You haven't blocked anyone.</Text>
        : (q.data ?? []).map((b) => (
          <View key={b.profile_id} style={styles.row}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.name} numberOfLines={1}>{b.name ?? "Player"}</Text>
            <Button label="Unblock" variant="secondary" busy={busy === b.profile_id} onPress={() => unblock(b.profile_id, b.name)} testID={`unblock-${b.profile_id}`} />
          </View>
        ))}
      {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert">{problem}</AlertText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md, ...elevation.card },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  name: { ...text.label, color: color.ink, flex: 1 },
  muted: { ...text.caption, color: color.muted },
  problem: { ...text.caption, color: color.danger },
});

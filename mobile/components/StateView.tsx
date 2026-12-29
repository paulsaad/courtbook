import { ActivityIndicator, StyleSheet, View } from "react-native";
import { PlainText as Text } from "./Text";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";
import { color, space, text, MAX_FONT_SCALE } from "../lib/theme";

/** The state's mark: a line icon in a soft circle, as the rest of the app (review, 4 Dec: states looked too basic). */
function Mark({ name, tone }: { name: IconName; tone: "calm" | "warn" }) {
  return (
    <View style={[styles.mark, { backgroundColor: tone === "warn" ? color.dangerSoft : color.cedarSoft }]} accessible={false} importantForAccessibility="no">
      <Icon name={name} size={28} color={tone === "warn" ? color.danger : color.cedarDeep} />
    </View>
  );
}
import { classify, type Failure } from "../lib/errors";
import { useAnnounce } from "../lib/announce";

/** Loading, empty and error states share one layout so every screen handles all three the same way. */
export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <View style={styles.wrap} accessibilityLabel={label}>
      <ActivityIndicator color={color.cedar} size="large" />
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{label}…</Text>
    </View>
  );
}

export function Empty({ title, body, action, onAction, icon }: { title: string; body?: string; action?: string; onAction?: () => void; icon?: IconName }) {
  return (
    <View style={styles.wrap}>
      <Mark name={/offline/i.test(title) ? "offline" : icon ?? "info"} tone="calm" />
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title}>{title}</Text>
      {body ? <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{body}</Text> : null}
      {action && onAction ? <Button label={action} onPress={onAction} /> : null}
    </View>
  );
}

const KINDS = new Set(["network", "auth", "refused", "unknown"]);
/** A failure that has already been classified (the game screens pass gameFailure()'s result): use it as it is.
 *  Classifying it again turned "No connection" and every game refusal into "Something went wrong" (WS9, 8 Dec). */
export function isFailure(x: unknown): x is Failure {
  const f = x as Partial<Failure> | null;
  return !!f && typeof f === "object" && !(f instanceof Error) && typeof f.message === "string" && KINDS.has(f.kind as string);
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const f = isFailure(error) ? error : classify(error);
  const title = f.kind === "network" ? "No connection" : "Couldn't load this";
  useAnnounce(f.message.startsWith(title) ? f.message : `${title}. ${f.message}`);   // read out when it replaces a screen (lib/announce.ts)
  return (
    <View style={styles.wrap} accessibilityRole="alert">
      <Mark name={f.kind === "network" ? "offline" : "alert"} tone={f.kind === "network" ? "calm" : "warn"} />
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title}>{title}</Text>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{f.message}</Text>
      {onRetry && f.kind !== "auth" ? <Button label="Try again" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space.xxl, paddingTop: space.xxxl, gap: space.md, alignItems: "stretch", justifyContent: "center" },
  mark: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", alignSelf: "center", marginBottom: space.xs },
  title: { ...text.heading, color: color.ink, textAlign: "center" },
  body: { ...text.body, color: color.muted, textAlign: "center" },
});

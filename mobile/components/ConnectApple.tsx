import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "./Button";
import { AlertText, Text } from "./Text";
import { supabase } from "../lib/supabase";
import { appleAvailable } from "../lib/appleAuth";
import { connectApple, hasApple, liveLinkDeps, LINK_TEXT, type LinkDeps, type LinkUser } from "../lib/appleLink";

/**
 * A1 (#187): Profile → "Connect Sign in with Apple". iPhone only (Apple's sheet), and only for an account without Apple.
 * The rules are in lib/appleLink.ts.
 */
export function ConnectApple({ user, deps, available }: { user: LinkUser; deps?: LinkDeps; available?: () => Promise<boolean> }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const running = useRef(false);   // two taps in one frame start one link, not two (busy disables the button a render later)
  useEffect(() => { void (available ?? appleAvailable)().then(setShown).catch(() => setShown(false)); }, [available]);
  if (!shown || (hasApple(user) && !said?.ok)) return null;
  if (said?.ok) return <Text variant="secondary" accessibilityRole="alert" testID="apple-link-done">{said.text}</Text>;

  async function press() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setSaid(null);
    const r = await connectApple(deps ?? liveLinkDeps(supabase.auth as never)).finally(() => { running.current = false; });
    setBusy(false);
    if (r.ok) setSaid({ ok: true, text: LINK_TEXT.done });
    else if (!r.cancelled) setSaid({ ok: false, text: r.message ?? LINK_TEXT.failed });
  }

  return (
    <View style={styles.block} testID="apple-link">
      <Button label={LINK_TEXT.button} variant="quiet" busy={busy} onPress={press} testID="apple-link-button" />
      <Text variant="caption">{LINK_TEXT.hint}</Text>
      {said ? <AlertText accessibilityRole="alert" testID="apple-link-problem">{said.text}</AlertText> : null}
    </View>
  );
}

const styles = StyleSheet.create({ block: { gap: 4 } });

import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "./Button";
import { AlertText, Text } from "./Text";
import { supabase, supabaseAnonKey, supabaseOrigin } from "../lib/supabase";
import { appleAvailable } from "../lib/appleAuth";
import { connectApple, hasApple, liveLinkDeps, LINK_TEXT, recheckApple, type LinkDeps, type LinkResult, type LinkUser } from "../lib/appleLink";
import { captureAfterApple } from "../lib/appleTokenCapture";

/**
 * A1 (#187): Profile → "Connect Sign in with Apple". iPhone only (Apple's sheet), and only for an account without Apple.
 * The rules are in lib/appleLink.ts.
 */
export function ConnectApple({ user, deps, available, frame, testID }: { user: LinkUser; deps?: LinkDeps; available?: () => Promise<boolean>; frame?: object; testID?: string }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string; unconfirmed?: boolean } | null>(null);
  const running = useRef(false);   // two taps in one frame start one link, not two (busy disables the button a render later)
  // Review of #192 (3 Dec): everything on this block belongs to one account. Another account (or leaving the screen)
  // starts a new epoch: what was said is cleared and an outstanding link or check is dropped when it answers.
  const epoch = useRef(0);
  const owner = useRef(user.id);
  if (owner.current !== user.id) {
    owner.current = user.id;
    epoch.current++;
    running.current = false;
  }
  const [shownFor, setShownFor] = useState(user.id);
  if (shownFor !== user.id) { setShownFor(user.id); setSaid(null); setBusy(false); }
  useEffect(() => () => { epoch.current++; }, []);
  useEffect(() => { void (available ?? appleAvailable)().then(setShown).catch(() => setShown(false)); }, [available]);
  if (!shown || (hasApple(user) && !said?.ok)) return null;
  // frame: the card around this block (Profile, P2). It is drawn only when there is something to show, so no empty card.
  if (said?.ok) return <View style={frame} testID={testID}><Text variant="secondary" accessibilityRole="alert" testID="apple-link-done">{said.text}</Text></View>;

  // #202: after a confirmed connection, Apple's one-time code goes to the server for this account (fire and forget)
  const live = () => deps ?? { ...liveLinkDeps(supabase.auth as never, { origin: supabaseOrigin, anonKey: supabaseAnonKey }), afterLink: captureAfterApple };
  /** Runs one operation for this account; its answer is used only if the same account and epoch are still current. */
  function begin(): (() => boolean) | null {
    if (running.current) return null;
    running.current = true;
    const mine = epoch.current;
    return () => epoch.current === mine;
  }

  async function press() {
    if (said?.unconfirmed) return;   // only "Check again" until the server settles the last attempt
    const current = begin();
    if (!current) return;
    const forUser = user.id;
    setBusy(true);
    setSaid(null);
    const r = await connectApple(live(), forUser).catch((): LinkResult => ({ ok: false, message: LINK_TEXT.unconfirmed, unconfirmed: true }));
    if (!current()) return;
    running.current = false;
    setBusy(false);
    if (r.ok) setSaid({ ok: true, text: LINK_TEXT.done });
    else if (!r.cancelled) setSaid({ ok: false, text: r.message ?? LINK_TEXT.failed, unconfirmed: r.unconfirmed });
  }

  async function recheck() {
    const current = begin();
    if (!current) return;
    setBusy(true);
    const r = await recheckApple(live(), user.id).catch(() => "unknown" as const);
    if (!current()) return;
    running.current = false;
    setBusy(false);
    if (r === "connected") setSaid({ ok: true, text: LINK_TEXT.done });
    else if (r === "not_connected") setSaid({ ok: false, text: LINK_TEXT.failed });
    else setSaid({ ok: false, text: LINK_TEXT.unconfirmed, unconfirmed: true });
  }

  return (
    <View style={frame} testID={testID}>
    <View style={styles.block} testID="apple-link">
      {said?.unconfirmed ? null : (
        <Button label={LINK_TEXT.button} variant="quiet" busy={busy} onPress={press} testID="apple-link-button" />
      )}
      <Text variant="caption">{LINK_TEXT.hint}</Text>
      {said ? <AlertText accessibilityRole="alert" testID="apple-link-problem">{said.text}</AlertText> : null}
      {said?.unconfirmed ? (
        <Button label={LINK_TEXT.checkAgain} variant="quiet" busy={busy} onPress={recheck} testID="apple-link-recheck" />
      ) : null}
    </View>
    </View>
  );
}

const styles = StyleSheet.create({ block: { gap: 4 } });

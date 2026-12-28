import { useEffect, useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "./Button";
import { BrandLogo } from "./Brand";
import { AlertText, PlainText as Text } from "./Text";
import { supabase } from "../lib/supabase";
import { signOutThisDevice } from "../lib/signOut";
import { useCoverShown } from "../lib/a11yCover";
import { useSession } from "../lib/session";
import { bearerRpc, CLOSED_TITLE, graceRequestText, HANDOVER_TEXT, ownDeletion, sessionSnapshot } from "../lib/accountClosing";
import { clearAccountClosed, deletionKey, gateShows, useDeletionView, viewOf, type DeletionView } from "../lib/deletionGate";
import { color, font, space, text, MAX_FONT_SCALE } from "../lib/theme";

/**
 * Paul, 28 Dec: the pending-deletion screen. While an account's deletion is pending (the reversible 24 hours) or under
 * way, it REPLACES the app: the screens underneath are not mounted, so nothing else is read or sent for the account
 * (Main's draft 128 refuses every other call). What it offers: when the deletion happens, Keep my account (while it
 * can still be kept), Sign out. Every call is bound to the account's own token.
 */
export function DeletionGate({ children }: { children: ReactNode }) {
  const session = useSession();
  if (session.status !== "signed-in") return <>{children}</>;
  // not keyed: a change of account must not remount the app beneath (the query and the screen below are per account)
  return <SignedInGate userId={session.session.user.id}>{children}</SignedInGate>;
}
function SignedInGate({ userId, children }: { userId: string; children: ReactNode }) {
  const v = useDeletionView(userId);
  if (!gateShows(v)) return <>{children}</>;
  // keyed by the account: nothing shown for one account carries over to another
  return <PendingDeletion key={v.userId} userId={v.userId} view={v.view} retry={v.refetch} />;
}

export const PENDING_TITLE = "Your account is set to be deleted";
export const CLOSED_BODY = "Its deletion is being processed. Records a club or the law needs us to keep, such as past bookings and payments, are kept without your name.";
export const UNKNOWN_TITLE = "We couldn't check your account";
export const UNKNOWN_BODY = "This account can't be used right now. Check your connection and try again.";
export const KEEP_FAILED = "That didn't work. Please try again.";
export const TOO_LATE = "Its deletion has already started, so it can't be kept.";

const rpc = bearerRpc((fn, a) => supabase.rpc(fn, a));

export function PendingDeletion({ userId, view, retry }: { userId: string; view: DeletionView; retry: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [triedKeep, setTriedKeep] = useState(false);
  useCoverShown();
  // a keep that came too late: the state moved on to closing; say why, once
  useEffect(() => { if (triedKeep && view.kind === "closed") setProblem(TOO_LATE); }, [triedKeep, view.kind]);

  const show = (next: DeletionView) => qc.setQueryData(deletionKey(userId), next);
  const keep = async () => {
    setBusy(true); setProblem(null); setTriedKeep(true);
    try {
      const snap = await sessionSnapshot(supabase.auth);
      if (!snap || snap.userId !== userId) return;   // another account is signed in now: the gate re-keys, nothing sent
      try { await rpc("cancel_account_deletion", {}, snap.token); } catch { /* lost: the state read below decides */ }
      // the answer decides nothing by itself (it may be lost or late): the account's own state does
      const after = await ownDeletion(rpc, supabase.auth, userId);
      if (!after.ok) { setProblem(KEEP_FAILED); return; }
      const next = viewOf(after.data);
      if (next.kind === "open") {
        clearAccountClosed();
        show(next);
        void qc.invalidateQueries();   // the app's screens read again, as the kept account
        return;
      }
      show(next);
      if (next.kind === "requested") setProblem(KEEP_FAILED);
    } finally { setBusy(false); }
  };
  const signOut = () => void signOutThisDevice(supabase.auth);

  const requested = view.kind === "requested";
  const closed = view.kind === "closed";
  return (
    <View style={styles.cover} accessibilityViewIsModal testID="deletion-gate">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.logo}><BrandLogo /></View>
        <View style={styles.box}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header" testID="deletion-gate-title">
            {requested ? PENDING_TITLE : closed ? CLOSED_TITLE : UNKNOWN_TITLE}
          </Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body} testID="deletion-gate-body">
            {requested ? graceRequestText(view.requestedAt) : closed ? (view.status === "held" ? HANDOVER_TEXT : CLOSED_BODY) : UNKNOWN_BODY}
          </Text>
          {problem && <AlertText style={styles.problem} testID="deletion-gate-problem">{problem}</AlertText>}
        </View>
        <View style={styles.actions}>
          {requested && <Button label="Keep my account" busy={busy} onPress={() => void keep()} testID="deletion-gate-keep" />}
          {!requested && !closed && <Button label="Try again" variant="secondary" onPress={retry} testID="deletion-gate-retry" />}
          <Button label="Sign out" variant={requested ? "quiet" : "primary"} disabled={busy} onPress={signOut} testID="deletion-gate-signout" />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, paddingTop: space.xxxl + space.lg, gap: space.xl, flexGrow: 1, justifyContent: "center" },
  logo: { alignItems: "center" },
  box: { gap: space.md },
  title: { fontFamily: font.semibold, fontSize: 26, lineHeight: 32, color: color.ink, textAlign: "center" },
  body: { ...text.body, color: color.muted, textAlign: "center" },
  problem: { ...text.caption, color: color.danger, textAlign: "center" },
  actions: { gap: space.md },
});

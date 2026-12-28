import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "./Button";
import { DeleteAccount } from "./DeleteAccount";
import { BrandLogo } from "./Brand";
import { AlertText, PlainText as Text } from "./Text";
import { supabase } from "../lib/supabase";
import { forgetAccountOnPhone, markClosing } from "../lib/forgetOnPhone";
import { useCoverShown } from "../lib/a11yCover";
import { useSession } from "../lib/session";
import { bearerRpc, CLOSED_KEPT_TEXT, CLOSED_TITLE, graceRequestText, HANDOVER_TEXT, ownDeletion, readSession, sessionSnapshot, signOutAccount, type SignOutOutcome } from "../lib/accountClosing";
import { clearAccountClosed, deletionKey, gateShows, readSeq, useDeletionView, viewOf, type DeletionRead, type DeletionView } from "../lib/deletionGate";
import { color, font, space, text, MAX_FONT_SCALE } from "../lib/theme";

/**
 * Paul, 28 Dec: the pending-deletion screen. While an account's deletion is pending (the reversible 24 hours) or under
 * way, it REPLACES the app: the screens underneath are not mounted, so nothing else is read or sent for the account
 * (Main's draft 128 refuses every other call). What it offers: when the deletion happens, Keep my account (while it
 * can still be kept), Sign out. Every call is bound to the account's own token.
 */
export function DeletionGate({ children }: { children: ReactNode }) {
  const session = useSession();
  const notice = useSyncExternalStore(subscribeNotice, signedOutNotice);
  if (session.status !== "signed-in") {
    // the closed account was signed out by the screen below: say so once, on the signed-out app
    if (notice && session.status === "signed-out") return <ClosedSignedOut status={notice.status} onDone={clearNotice} />;
    return <>{children}</>;
  }
  // not keyed: a change of account must not remount the app beneath (the query and the screen below are per account)
  return <SignedInGate userId={session.session.user.id}>{children}</SignedInGate>;
}
function SignedInGate({ userId, children }: { userId: string; children: ReactNode }) {
  const v = useDeletionView(userId);
  if (!gateShows(v)) return <>{children}</>;
  // keyed by the account: nothing shown for one account carries over to another
  return <PendingDeletion key={v.userId} userId={v.userId} view={v.view} checking={v.checking} retry={v.refetch} />;
}

/**
 * Main's review (R4 parity with the website, 28 Dec): a closed account is signed out. The sign-out is bound to that
 * account (signOutAccount: never another account's session, never on an unreadable one), and this phone's data of it is
 * forgotten as at a cold start (session.tsx; a failed removal leaves the closing marker, retried). Then the signed-out
 * app says once what happened.
 */
let notice: { status: string } | null = null;
const noticeListeners = new Set<() => void>();
const subscribeNotice = (l: () => void) => { noticeListeners.add(l); return () => { noticeListeners.delete(l); }; };
const signedOutNotice = () => notice;
function setNotice(n: { status: string } | null) { notice = n; for (const l of [...noticeListeners]) l(); }
const clearNotice = () => setNotice(null);
/** tests only */
export function __resetClosedNotice() { notice = null; noticeListeners.clear(); }

export const SIGNED_OUT_TITLE = "You've been signed out";
export const SIGNED_OUT_OK = "OK";
function ClosedSignedOut({ status, onDone }: { status: string; onDone: () => void }) {
  useCoverShown();
  return (
    <View style={styles.cover} accessibilityViewIsModal testID="deletion-signed-out">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.logo}><BrandLogo /></View>
        <View style={styles.box}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header">{SIGNED_OUT_TITLE}</Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{CLOSED_TITLE}</Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{status === "held" ? HANDOVER_TEXT : CLOSED_BODY}</Text>
        </View>
        <View style={styles.actions}>
          <Button label={SIGNED_OUT_OK} onPress={onDone} testID="deletion-signed-out-ok" />
        </View>
      </ScrollView>
    </View>
  );
}

/** Sign `userId` out because its account is closed; what the phone shows afterwards. Exported for tests. */
export async function signOutClosed(userId: string, status: string, deps: {
  signOut: (subject: string) => Promise<SignOutOutcome>;
  forget: (userId: string) => Promise<boolean>;
  mark: (userId: string) => Promise<void>;
} = { signOut: (u) => signOutAccount(supabase.auth, u), forget: (u) => forgetAccountOnPhone(u), mark: (u) => markClosing(u) }): Promise<SignOutOutcome> {
  let out: SignOutOutcome;
  try { out = await deps.signOut(userId); } catch { out = "unknown"; }
  if (out === "done") {
    try { if (!(await deps.forget(userId))) await deps.mark(userId); } catch { /* best effort: only that account's key reads it */ }
    setNotice({ status });
  }
  return out;
}

/** Sign out of THIS phone only, and only if `userId` is the account signed in right before (never another's, never an
 *  unreadable session). Exported for tests. */
export async function signOutLocalOnly(userId: string, auth: Parameters<typeof readSession>[0] & { signOut: (o: { scope: "local" }) => PromiseLike<unknown> } = supabase.auth): Promise<SignOutOutcome> {
  const before = await readSession(auth);
  if (before.kind === "unknown") return "unknown";
  if (before.kind === "none") return "done";
  if (before.id !== userId) return "elsewhere";
  try { await auth.signOut({ scope: "local" }); } catch { /* reported from what the phone holds now */ }
  const after = await readSession(auth);
  return after.kind === "none" ? "done" : after.kind === "unknown" ? "unknown" : after.id === userId ? "kept" : "elsewhere";
}

export const PENDING_TITLE = "Your account is set to be deleted";
export const CLOSED_BODY = "Its deletion is being processed. Records a club or the law needs us to keep, such as past bookings and payments, are kept without your name.";
export const UNKNOWN_TITLE = "We couldn't check your account";
export const CHECKING_TITLE = "Checking your account…";
export const UNKNOWN_BODY = "This account can't be used right now. Check your connection and try again.";
export const KEEP_FAILED = "That didn't work. Please try again.";
export const TOO_LATE = "Its deletion has already started, so it can't be kept.";

const rpc = bearerRpc((fn, a) => supabase.rpc(fn, a));

export function PendingDeletion({ userId, view, checking = false, retry }: { userId: string; view: DeletionView; checking?: boolean; retry: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [triedKeep, setTriedKeep] = useState(false);
  useCoverShown();
  // a keep that came too late: the state moved on to closing; say why, once
  useEffect(() => { if (triedKeep && view.kind === "closed") setProblem(TOO_LATE); }, [triedKeep, view.kind]);

  // `started`: the refusal number when the read behind `next` started (a refusal during it stays newer)
  const show = (next: DeletionView, started: number) => qc.setQueryData<DeletionRead>(deletionKey(userId), { view: next, seq: started });
  const keep = async () => {
    setBusy(true); setProblem(null); setTriedKeep(true);
    try {
      const snap = await sessionSnapshot(supabase.auth);
      if (!snap || snap.userId !== userId) return;   // another account is signed in now: the gate re-keys, nothing sent
      try { await rpc("cancel_account_deletion", {}, snap.token); } catch { /* lost: the state read below decides */ }
      // the answer decides nothing by itself (it may be lost or late): the account's own state does
      const started = readSeq();
      const after = await ownDeletion(rpc, supabase.auth, userId);
      if (!after.ok) { setProblem(KEEP_FAILED); return; }
      const next = viewOf(after.data);
      if (next.kind === "open") {
        clearAccountClosed(userId);
        show(next, started);
        void qc.invalidateQueries();   // the app's screens read again, as the kept account
        return;
      }
      show(next, started);
      if (next.kind === "requested") setProblem(KEEP_FAILED);
    } finally { setBusy(false); }
  };
  const signingOut = useRef(false);
  const signOutNow = async (status: string) => {
    if (signingOut.current) return;
    signingOut.current = true; setBusy(true);
    try {
      const out = await signOutClosed(userId, status);
      if (out === "kept" || out === "unknown") setProblem(CLOSED_KEPT_TEXT);
    } finally { signingOut.current = false; setBusy(false); }
  };
  // a closed account is signed out at once (once per screen; Sign out below retries)
  const autoTried = useRef(false);
  useEffect(() => {
    if (view.kind !== "closed" || autoTried.current) return;
    autoTried.current = true;
    void signOutNow(view.status);
  }, [view]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Sign out (any state): only this account, as above; while pending it ends this phone's sign-in, nothing else
  const signOut = () => void (view.kind === "closed" ? signOutNow(view.status) : signOutAccountHere());
  const signOutAccountHere = async () => {
    if (signingOut.current) return;
    signingOut.current = true; setBusy(true);
    try {
      const out = await signOutLocalOnly(userId);
      if (out === "kept" || out === "unknown") setProblem(KEEP_FAILED);
    } finally { signingOut.current = false; setBusy(false); }
  };

  const requested = view.kind === "requested";
  const closed = view.kind === "closed";
  return (
    <View style={styles.cover} accessibilityViewIsModal testID="deletion-gate">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.logo}><BrandLogo /></View>
        <View style={styles.box}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header" testID="deletion-gate-title">
            {requested ? PENDING_TITLE : closed ? CLOSED_TITLE : checking ? CHECKING_TITLE : UNKNOWN_TITLE}
          </Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body} testID="deletion-gate-body">
            {requested ? graceRequestText(view.requestedAt) : closed ? (view.status === "held" ? HANDOVER_TEXT : CLOSED_BODY) : checking ? "" : UNKNOWN_BODY}
          </Text>
          {problem && <AlertText style={styles.problem} testID="deletion-gate-problem">{problem}</AlertText>}
        </View>
        <View style={styles.actions}>
          {requested && <Button label="Keep my account" busy={busy} onPress={() => void keep()} testID="deletion-gate-keep" />}
          {/* Main D-3: as on the Profile card and the website's page, the deletion can be made now (its usual steps) */}
          {requested && <DeleteAccount nowOnly />}
          {!requested && !closed && !checking && <Button label="Try again" variant="secondary" onPress={retry} testID="deletion-gate-retry" />}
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

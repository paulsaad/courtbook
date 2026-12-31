import { tr, ltr } from "../lib/i18n";
import { useEffect, useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";
import { TextInput } from "./TextInput";
import { Button } from "./Button";
import { supabase } from "../lib/supabase";
import {
  CLOSE_FAILED, closeMyAccount, legacyRequestText, passwordAndClose, REAUTH_TEXT, REAUTH_UNREACHABLE, sendReauthCode, verifyAndClose,
  HANDOVER_TEXT, CONFIRM_EFFECTS, CONFIRM_TEXT, CONFIRM_TITLE, graceRequestText, type CloseResult,
} from "../lib/accountClosing";
import { color, font, radius, space, text, MAX_FONT_SCALE, elevation } from "../lib/theme";
import {
  appleDeletionOn, deleteWithApple, deleteWithFallback, MISMATCH_TEXT, REVOCATION_NOTE, UNKNOWN_TEXT,
  type AppleDeletionOutcome,
} from "../lib/appleDeletion";
import { nativeAppleDeletionDeps } from "../lib/appleDeletionNative";
import { verifyCodeSameAccount } from "../lib/sameAccount";
import { AlertText, PlainText as Text } from "./Text";
import { APP_NAME } from "../lib/brand";
import { useSession } from "../lib/session";
import { clearClosing, forgetAccountOnPhone, markClosing } from "../lib/forgetOnPhone";
import { ACCOUNT_CHANGED, authConfirms, bearerRpc, CLOSE_MESSAGES, closedAlert, ownDeletion, phoneOf, sessionSnapshot, sessionUser, signOutAccount } from "../lib/accountClosing";
import { GRACE_MESSAGES, GRACE_UNKNOWN } from "../lib/deletionCode";
import { DELETION_CODE_TEXT, deletionCodeOn, requestDeletionCode, GRACE_BUTTON, GRACE_CONFIRM_BUTTON, GRACE_CONFIRM_LEAD, GRACE_CONFIRM_TITLE, RELAY_TEXT, RELAY_TEXT_PENDING, TRY_CODE_BUTTON, type CloseOutcome } from "../lib/deletionCode";
import { liveDeletionCodeDeps } from "../lib/deletionCodeNative";
import { noteAccountClosed } from "../lib/accountClosedSignal";
import { DeletionCodeStep } from "./DeletionCodeStep";

/**
 * Profile → Delete account (M2, 0086; Apple and Google require deletion inside the app). One confirmation; the account
 * is closed at once and the app signs out (lib/accountClosing.ts). Before 0079/0086 exist, my_account_deletion is
 * missing and nothing is shown.
 * Review 23 Nov: a session not signed in within 10 minutes is asked for an email code first (then the same close, no
 * second confirmation); while automatic processing is not running the app does not close (the database refuses, the
 * card says to try later or use the website); a request made in an older app version shows "Keep my account".
 */
/** E7: shown when a recent sign-in is needed but the email code could not be sent. */
const REAUTH_UNSENT_TEXT = "For your security, confirm it's you before deleting your account. We couldn't send the code to your email just now: send it again, or confirm with your password if you sign in with one.";
type Mine = { status?: string; requested_at?: string; closed?: boolean } | null;
// Main correction 1 (27 Dec night): every deletion call carries the token of the account it is for (bearerRpc)
const rpc = bearerRpc((fn, a) => supabase.rpc(fn, a));

/**
 * `nowOnly` (Main D-3, 28 Dec: the pending-deletion screen keeps "Delete my account now…", as the Profile card and the
 * website's /account-pending do): while the 24 hours run, only that button and its steps — the screen itself shows the
 * request's text and Keep my account. In any other state it shows nothing.
 */
export function DeleteAccount({ nowOnly = false }: { nowOnly?: boolean } = {}) {
  const session = useSession();
  // the account being closed, captured while it is signed in (the close signs it out)
  const closing = session.status === "signed-in" ? session.session.user.id : null;
  /** The call for `closing`, with its own token from the same session read; another account signed in → not sent (null). */
  // (each use writes its call out in full, so the release check still sees every function name called)
  const callAs = async <T,>(send: (token: string) => PromiseLike<T>): Promise<T | null> => {
    const snap = await sessionSnapshot(supabase.auth);
    if (!closing || !snap || snap.userId !== closing) return null;
    return send(snap.token);   // a throw (network) reaches the caller, as before
  };
  const [mine, setMine] = useState<Mine | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [code, setCode] = useState("");
  // E1 (on by default since 16 Dec; EXPO_PUBLIC_APPLE_DELETION=0 turns it off): Apple-linked accounts confirm with Apple; the email code is
  // the fallback, and then the same server call. Off: everything below works exactly as before.
  const [appleOn, setAppleOn] = useState(false);
  // Apple 5.1.1(v): an Apple-linked account closed WITHOUT a confirmed revocation (the deletion code on Android, or on
  // iOS when Apple's sheet could not be used, and no stored token revoked) is told how to remove the app from its Apple ID
  const [appleLinked, setAppleLinked] = useState(false);
  const [fallbackIntent, setFallbackIntent] = useState<string | null>(null);
  const [codeSent, setCodeSent] = useState(false);          // E7: false when the email code could not be sent
  const [usePassword, setUsePassword] = useState(false);   // E7: the reviewer account confirms with its password
  const [password, setPassword] = useState("");
  // WS9: the dedicated deletion code (on with EXPO_PUBLIC_DELETION_CODE=1; a server without its routes → the flow above)
  const [relay, setRelay] = useState(false);   // 409 relay_not_ready: try a code, or the 24-hour request
  const [graceAsk, setGraceAsk] = useState(false);   // 26 Dec (Paul, Main 0ece1718): the 24-hour request has its own confirmation
  const [requestedHere, setRequestedHere] = useState(false);   // a 24-hour request made on this screen: its own wording
  const [codeStep, setCodeStep] = useState<{ email: string | null; expiresAt: number | null; retryAfterS: number | null } | null>(null);

  useEffect(() => {
    let live = true;
    // bound to the account this screen is for (Main correction 1); another account signed in → nothing read (unknown)
    void callAs((t) => rpc("my_account_deletion", {}, t)).then((r) => { if (live) setMine(!r || r.error ? undefined : ((r.data as Mine) ?? null)); });
    Promise.resolve().then(() => supabase.auth.getUser()).then(({ data }) => {
      if (live) setAppleLinked(!!data?.user?.identities?.some((i: { provider?: string }) => i.provider === "apple"));
    }).catch(() => undefined);
    // on iOS unless the kill switch is set ("0"): then this screen makes exactly the calls it made before E1
    if (process.env.EXPO_PUBLIC_APPLE_DELETION !== "0" && Platform.OS === "ios") {
      Promise.resolve().then(() => supabase.auth.getUser()).then(({ data }) => {   // never throws into the render
        if (live) setAppleOn(appleDeletionOn(process.env.EXPO_PUBLIC_APPLE_DELETION, Platform.OS, data.user) && !!nativeAppleDeletionDeps());
      }).catch(() => undefined);
    }
    return () => { live = false; };
  }, []);
  // Paul, 29 Dec: every button that only leaves a step. On the pending-deletion screen the deletion stays scheduled, so
  // "Keep my account" there would be untrue; the button that does cancel it is DeletionGate's own
  const stepBack = nowOnly ? "Go back" : "Keep my account";
  if (mine === undefined) return null;

  // a recent sign-in is needed: send the code, and show the step whenever the account's address is known, even if
  // sending failed, so the password confirmation (E7) never depends on email delivery
  const askReauth = async () => {
    const sent = await sendReauthCode(supabase.auth);
    if (sent.email) { setCodeFor(sent.email); setCode(""); }
    setCodeSent(!("message" in sent));
    if ("message" in sent) setProblem(sent.message);
  };
  const who = closing;
  const done = async (r: CloseResult) => {
    // a failed removal keeps the account's marker, retried at the next start (review 8 Dec, finding 2)
    if (r.ok) {
      if (who && await forgetAccountOnPhone(who)) await clearClosing(who);
      setCodeFor(null); setUsePassword(false); setPassword("");
      // Paul A2: another account signed in meanwhile was left alone; say so rather than "you've been signed out"
      // Paul A2 / 28 Dec: the message follows what this phone shows now (another account, an unreadable session, or the
      // closed account still signed in here); account-specific notes go only to the closed account
      const m = closedAlert(phoneOf(r), [r.handovers ? HANDOVER_TEXT : null]);
      Alert.alert(m.title, m.body);
      return;
    }
    // gate 5: nothing was written (refused, a fresh sign-in needed) → the marker goes; an unknown outcome keeps it
    // A7 (26 Dec): only an unknown outcome (answer and follow-up read both failed) keeps it; a read that showed the
    // account open, or a refusal, means nothing was written
    if (who && ("reauth" in r || !r.unknown)) await clearClosing(who);   // incl. r.changed: nothing was sent
    if ("reauth" in r) { await askReauth(); return; }
    setProblem(r.message);
  };
  const appleDone = async (o: AppleDeletionOutcome) => {
    switch (o.kind) {
      case "closed":
        if (who && await forgetAccountOnPhone(who)) await clearClosing(who);   // a failed removal keeps the marker
        setCodeFor(null); setFallbackIntent(null);
        { const m = closedAlert(o.phone ?? "done", [o.handovers ? HANDOVER_TEXT : null, o.revocation === "done" ? null : REVOCATION_NOTE]); Alert.alert(m.title, m.body); }
        return;
      case "use_fallback": {
        setFallbackIntent(o.intent);
        const sent = await sendReauthCode(supabase.auth);
        if ("message" in sent) setProblem(sent.message); else { setCodeFor(sent.email); setCode(""); setCodeSent(true); }   // unchanged (E1)
        return;
      }
      case "not_configured": await done(await closeMyAccount(rpc, supabase.auth, closing)); return;   // the existing flow
      case "account_mismatch": if (who) await clearClosing(who); setProblem(MISMATCH_TEXT); return;
      case "unknown": setProblem(UNKNOWN_TEXT); return;   // outcome unknown: the closing marker stays (gate 5)
      case "refused": if (who) await clearClosing(who); setProblem(o.message); return;
    }
  };
  // review 30 Nov: every action ends the busy state, even if a sign-in or network call throws; the person can retry
  const step = async (action: () => Promise<void>) => {
    setBusy(true); setProblem(null);
    try { await action(); } catch { setProblem(REAUTH_UNREACHABLE); } finally { setBusy(false); }
  };
  const codeDeps = () => liveDeletionCodeDeps(async () => { if (who) await markClosing(who); });
  const codeOutcome = async (o: CloseOutcome) => {
    if (o.kind === "closed") {
      setCodeStep(null);
      if (who && await forgetAccountOnPhone(who)) await clearClosing(who);
      // 28 Dec (#517): the same bound sign-out as the other paths (was an unchecked local sign-out)
      const phone = await signOutAccount(supabase.auth, who).catch(() => "unknown" as const);
      const m = closedAlert(phone, [o.handovers ? HANDOVER_TEXT : null, (o.appleLinked ?? appleLinked) && !o.appleRevoked ? REVOCATION_NOTE : null]);
      Alert.alert(m.title, m.body);
      return;
    }
    if (o.kind === "refused") { if (who) await clearClosing(who); return; }   // nothing changed; the step shows why
    if (o.kind === "unknown") {
      setProblem(DELETION_CODE_TEXT.unknown);
      // interrupted: the account's own state decides (the closing marker stays until it is known)
      const own = await ownDeletion(rpc, supabase.auth, who);   // bound read (Main correction 1)
      const st = own.ok ? (own.data?.closed === true ? "closed" : "open") : "unknown";
      if (st === "closed") await codeOutcome({ kind: "closed", already: true, handovers: 0, appleRevoked: false });
      else if (st === "open") { if (who) await clearClosing(who); setProblem(CLOSE_FAILED); }
    }
  };
  // Paul A2 (27 Dec night): every action is for the account this screen opened with (`who`); if another account is
  // signed in by the time it is pressed, nothing is sent
  const sameAccount = async () => !!who && (await sessionUser(supabase.auth)) === who;
  const close = () => step(async () => {
    if (!(await sameAccount())) { setProblem(ACCOUNT_CHANGED); return; }
    if (deletionCodeOn() && !appleOn && who) {
      const deps = codeDeps();
      const r = deps ? await requestDeletionCode(deps, who) : ({ kind: "not_supported" } as const);
      if (r.kind === "sent") { setCodeStep({ email: session.status === "signed-in" ? session.session.user.email ?? null : null, expiresAt: r.expiresAt, retryAfterS: r.retryAfterS }); return; }
      if (r.kind === "refused") { setProblem(r.message); return; }
      if (r.kind === "aborted") return;
      if (r.kind === "relay") { setRelay(true); return; }
      // not_supported: the server has no deletion-code routes yet → the existing flow, unchanged
    }
    if (who) await markClosing(who);   // gate 5: written before the close is sent; settled at the next start if the app dies
    const deps = appleOn ? nativeAppleDeletionDeps() : null;
    if (deps) await appleDone(await deleteWithApple(deps));
    else await done(await closeMyAccount(rpc, supabase.auth, closing));
  });
  const confirmCode = async () => {
    if (!codeFor) return;
    await step(async () => {
      if (who) await markClosing(who);
      const deps = fallbackIntent ? nativeAppleDeletionDeps() : null;
      if (deps && fallbackIntent) {
        // the fallback: the email code gives the app's own session a recent sign-in, then the same server call with the
        // same server-bound intent. Review 29 Nov: only if the code signed in the SAME account (lib/sameAccount.ts).
        const v = await verifyCodeSameAccount(supabase.auth, codeFor, code);
        if (!v.ok) setProblem(v.message);
        else await appleDone(await deleteWithFallback(deps, fallbackIntent, who));
      } else {
        await done(await verifyAndClose(supabase.auth, rpc, supabase.auth, codeFor, code, closing));
      }
    });
  };
  const confirmPassword = async () => {
    if (!codeFor || !password) return;
    await step(async () => { if (who) await markClosing(who); await done(await passwordAndClose(supabase.auth, rpc, supabase.auth, codeFor, password, closing)); });
  };
  // the relay panel's choices: a sign-in code (the existing flow, which asks for one when needed), or the 24-hour request
  const tryCode = () => step(async () => {
    if (!(await sameAccount())) { setProblem(ACCOUNT_CHANGED); return; }
    setRelay(false);
    if (who) await markClosing(who);
    await done(await closeMyAccount(rpc, supabase.auth, closing));
  });
  const graceRequest = () => step(async () => {
    let answer: { data: unknown; error: { message?: string } | null } | null;
    try { answer = await callAs((t) => rpc("request_account_deletion", { p_via: "app" }, t)); } catch { answer = { data: null, error: { message: "network" } }; }
    if (!answer) { setProblem(ACCOUNT_CHANGED); return; }   // nothing was sent
    const { data, error } = answer;
    // Paul A2: switched while the request was out → show nothing of either account (this screen re-reads the new one)
    if (!(await sameAccount())) return;
    if (error) {
      // Main's b9668a9f (A8): this route still refuses club team members; say plainly nothing was requested
      const refused = GRACE_MESSAGES[error.message ?? ""];
      if (refused) { setProblem(refused); return; }
      // Main's review (26 Dec): never suggest a request that wasn't made, nor deny one that was. The answer may have been
      // lost after the request committed: read the account's state; only a recorded request shows as requested.
      // Main M3 (27 Dec): only a read made as the asking account (before and after) counts; "nothing" also needs Auth's
      // confirmation of that same account
      const r = await ownDeletion(rpc, supabase.auth, closing);
      if (r.ok && r.data?.status === "requested") { setRelay(false); setGraceAsk(false); setRequestedHere(true); setMine(r.data); if (closing) noteAccountClosed(closing); return; }
      if (r.ok && r.data === null && closing && (await authConfirms(supabase.auth, closing))) { setProblem(CLOSE_FAILED); return; }   // nothing was changed
      setProblem(GRACE_UNKNOWN); return;   // can't tell: say so, and how to check
    }
    setRelay(false); setGraceAsk(false); setRequestedHere(true);
    if (closing) noteAccountClosed(closing);   // the pending-deletion screen reads the state and takes over (lib/deletionGate)
    const d = (data ?? {}) as { status?: string; requested_at?: string };
    setMine({ status: d.status ?? "requested", requested_at: d.requested_at });
  });
  const keep = () => step(async () => {
    const answer = await callAs((t) => rpc("cancel_account_deletion", {}, t));
    if (!answer) { setProblem(ACCOUNT_CHANGED); return; }   // nothing was sent
    const { error } = answer;
    if (!(await sameAccount())) return;   // Paul A2: as above
    if (error) setProblem("That didn't work. Please try again."); else { setMine(null); setRequestedHere(false); }
  });
  // Paul, 29 Dec: on the pending-deletion screen the 24-hour deletion is already scheduled, so the dialog's cancel button
  // only closes the dialog; "Keep my account" there would wrongly suggest the deletion was cancelled ("Go back")
  const ask = () => Alert.alert(CONFIRM_TITLE, CONFIRM_TEXT, [
    { text: stepBack, style: "cancel" },
    { text: "Delete my account", style: "destructive", onPress: close },
  ]);

  return (
    <View style={nowOnly ? styles.plain : styles.card} testID="delete-account">
      {codeStep && who && codeDeps() ? (
        <DeletionCodeStep userId={who} email={codeStep.email} expiresAt={codeStep.expiresAt} retryAfterS={codeStep.retryAfterS} deps={codeDeps()!} onOutcome={(o) => { void codeOutcome(o); }}
          onCancel={() => { setCodeStep(null); setProblem(null); }} />
      ) : codeFor ? (
        <>
          {codeSent ? (
            <>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{`${REAUTH_TEXT} ${ltr(codeFor)}`}</Text>
              <TextInput value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
                maxLength={10} accessibilityLabel={tr("Sign-in code")} style={styles.input} testID="delete-account-code" maxFontSizeMultiplier={MAX_FONT_SCALE} />
              <Button label="Confirm and delete my account" variant="dangerSolid" busy={busy} disabled={code.replace(/\D/g, "").length < 6} onPress={confirmCode} testID="delete-account-code-confirm" />
            </>
          ) : (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body} testID="delete-account-reauth-unsent">{REAUTH_UNSENT_TEXT}</Text>
          )}
          <Button label={codeSent ? "Send a new code" : "Send the code again"} variant="secondary" disabled={busy}
            onPress={() => { setProblem(null); void askReauth(); }} testID="delete-account-resend" />
          {fallbackIntent ? null : usePassword ? (
            <>
              <TextInput value={password} onChangeText={setPassword} secureTextEntry textContentType="password" autoComplete="current-password"
                autoCapitalize="none" autoCorrect={false} accessibilityLabel={tr("Password")} placeholder={tr("Password")} placeholderTextColor={color.muted}
                style={styles.password} testID="delete-account-password" maxFontSizeMultiplier={MAX_FONT_SCALE} />
              <Button label="Confirm with my password and delete" variant="dangerSolid" busy={busy} disabled={!password} onPress={confirmPassword} testID="delete-account-password-confirm" />
            </>
          ) : (
            <Button label="I sign in with a password" variant="quiet" disabled={busy} onPress={() => setUsePassword(true)} testID="delete-account-use-password" />
          )}
          <Button label={stepBack} variant="quiet" disabled={busy} onPress={() => { setCodeFor(null); setCodeSent(false); setFallbackIntent(null); setProblem(null); setUsePassword(false); setPassword(""); }} />
        </>
      ) : relay && graceAsk ? (
        <View testID="delete-account-grace" accessibilityRole="alert" style={{ gap: space.md }}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.title} accessibilityRole="header">{GRACE_CONFIRM_TITLE}</Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{GRACE_CONFIRM_LEAD}</Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{CONFIRM_EFFECTS}</Text>
          <Button label={GRACE_CONFIRM_BUTTON} variant="dangerSolid" busy={busy} onPress={graceRequest} testID="delete-account-grace-confirm" />
          <Button label={stepBack} variant="secondary" disabled={busy} onPress={() => { setGraceAsk(false); setRelay(false); setProblem(null); }} testID="delete-account-grace-keep" />
        </View>
      ) : relay ? (
        <View testID="delete-account-relay" style={{ gap: space.md }}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{nowOnly ? RELAY_TEXT_PENDING : RELAY_TEXT}</Text>
          <Button label={TRY_CODE_BUTTON} variant="secondary" disabled={busy} onPress={tryCode} testID="delete-account-relay-code" />
          {/* 30 Dec: on the pending screen a 24-hour request is already running; never offer a second one */}
          {nowOnly ? null : <Button label={GRACE_BUTTON} variant="danger" disabled={busy} onPress={() => { setProblem(null); setGraceAsk(true); }} testID="delete-account-relay-24h" />}
          <Button label={stepBack} variant="quiet" disabled={busy} onPress={() => { setRelay(false); setProblem(null); }} />
        </View>
      ) : nowOnly && mine?.status === "requested" ? (
        <Button label="Delete my account now…" variant="danger" disabled={busy} onPress={ask} testID="delete-account-request" />
      ) : nowOnly ? null : mine?.status === "requested" ? (
        <>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.body}>{requestedHere ? graceRequestText(mine.requested_at) : legacyRequestText(mine.requested_at)}</Text>
          <Button label="Keep my account" variant="secondary" busy={busy} onPress={keep} testID="delete-account-keep" />
          <Button label="Delete my account now…" variant="danger" disabled={busy} onPress={ask} testID="delete-account-request" />
        </>
      ) : (
        <>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.muted}>Permanently delete your {APP_NAME} account and your personal data.</Text>
          <Button label="Delete my account…" variant="danger" busy={busy} onPress={ask} testID="delete-account-request" />
        </>
      )}
      {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.problem} accessibilityRole="alert">{problem}</AlertText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  plain: { gap: space.md },
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md, ...elevation.card },
  title: { ...text.body, fontFamily: font.bold, color: color.ink },
  body: { ...text.body, color: color.ink },
  muted: { ...text.caption, color: color.muted },
  problem: { ...text.caption, color: color.danger },
  password: { minHeight: 48, borderWidth: 1, borderColor: color.line2, borderRadius: radius.md, paddingHorizontal: space.md, fontSize: 16, color: color.ink, backgroundColor: color.card },
  input: { minHeight: 48, borderWidth: 1, borderColor: color.line2, borderRadius: radius.md, paddingHorizontal: space.md, fontFamily: font.semibold, fontSize: 20, letterSpacing: 4, color: color.ink, backgroundColor: color.card },
});

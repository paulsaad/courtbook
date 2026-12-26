import { tr, ltr } from "../lib/i18n";
import { GoogleMark } from "../components/GoogleMark";
import { BrandLogo } from "../components/Brand";
import { useEffect, useState } from "react";
import { sendCodeError, verifyCodeError } from "@shared/authText";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { TextInput } from "../components/TextInput";
import { KeyboardAware } from "../components/KeyboardAware";
import { router, useLocalSearchParams } from "expo-router";
import { LEGAL_PAGES, openLegalPage } from "../lib/legal";
import * as AppleAuthentication from "expo-apple-authentication";
import * as WebBrowser from "expo-web-browser";
import { supabase } from "../lib/supabase";
import { AUTH_REDIRECT_URL } from "../lib/authRedirect";
import { appleAvailable, NEW_APPLE_ACCOUNT, saveAppleName, signInWithApple } from "../lib/appleAuth";
import { signOutThisDevice } from "../lib/signOut";
import { installedVariant } from "../lib/appIdentity";
import { PASSWORD_HELP, PASSWORD_LINK, passwordErrorText, passwordReady, passwordSignInMode, type PasswordSignInMode } from "../lib/passwordSignIn";
import { color, radius, TOUCH } from "../lib/theme";
import { CODE_MAX, cleanCode, codeReady } from "../lib/otpCode";
import { safeReturnPath } from "../lib/safeReturn";
import { AUTH_RETURN_TEXT, readAuthReturn } from "../lib/authReturn";
import { diagnose } from "../lib/diagnostics";
import { AlertText, PlainText as Text } from "../components/Text";
import { captureAfterApple } from "../lib/appleTokenCapture";

type Stage = "email" | "code";

/**
 * Sign-in opens as a sheet over whatever the person was doing (reserving, joining, or a session
 * that expired) and closes back onto it. `returnTo` is only used when there is nothing underneath,
 * e.g. the app was opened straight onto this screen.
 */
/** Runs `act` only while `userId` is still the account signed in on this phone. */
async function forNewAccount(userId: string, act: () => PromiseLike<unknown>): Promise<void> {
  const now = (await supabase.auth.getSession()).data.session?.user.id;
  if (now === userId) await act();
}

export default function SignIn() {
  // E7: password sign-in in both apps (staging test accounts; the live store-reviewer account). lib/passwordSignIn.ts
  const passwordMode = passwordSignInMode(installedVariant);
  const { returnTo, reason } = useLocalSearchParams<{ returnTo?: string; reason?: string }>();
  const [apple, setApple] = useState(false);
  useEffect(() => {
    void appleAvailable().then(setApple);
  }, []);

  function finish() {
    if (router.canGoBack()) router.back();
    else router.replace(safeReturnPath(returnTo));
  }

  async function appleSignIn() {
    setBusy(true);
    setError(null);
    const result = await signInWithApple();
    setBusy(false);
    if (result.ok && result.newAccount) {
      // A2 (#187): a new account was just made for this Apple ID (with Hide My Email it can't be matched to an existing
      // one). Nothing is written to it until the person chooses: Sign out leaves it empty; Continue keeps it.
      Alert.alert(NEW_APPLE_ACCOUNT.title, NEW_APPLE_ACCOUNT.body, [
        // Both choices are for the account the notice was shown for: if another account is signed in by the time the
        // person taps (review of #192, 3 Dec), the stale notice signs nobody out and writes nothing.
        { text: NEW_APPLE_ACCOUNT.signOut, style: "cancel", onPress: () => { void forNewAccount(result.userId, () => signOutThisDevice(supabase.auth)); } },
        // #202: the Apple code goes to the server only once the person keeps the new account (Continue), never on Sign out
        { text: NEW_APPLE_ACCOUNT.continue, onPress: () => { void forNewAccount(result.userId, () => { try { captureAfterApple(result.userId, result.code); } catch { /* never blocks */ } return saveAppleName(result.userId, result.name).finally(finish); }); } },
      ], { cancelable: false });
    } else if (result.ok) {
      finish();
      try { captureAfterApple(result.userId, result.code); } catch { /* #202: fire and forget; never blocks the sign-in */ }
    }
    else if (!result.cancelled) setError(result.message ?? "Apple sign-in failed. Use your email instead.");
  }

  const [stage, setStage] = useState<Stage>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim() });
    setBusy(false);
    if (error) {
      setError(sendCodeError(error));
      return;
    }
    setCode("");
    setStage("code");
  }

  async function verifyCode() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: cleanCode(code), type: "email" });
    setBusy(false);
    if (error) {
      setError(verifyCodeError(error));
      return;
    }
    finish();
  }

  async function google() {
    setBusy(true);
    setError(null);
    // The browser must be told to come back to the app rather than to a web
    // page, and Supabase must already have this exact URL on its allow list.
    const redirectTo = AUTH_REDIRECT_URL;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
    });
    if (error || !data?.url) {
      setBusy(false);
      setError("Google sign-in is not available right now. Use your email instead.");
      return;
    }

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== "success") {
      setBusy(false);
      // Dismissed or cancelled: not an error worth shouting about.
      return;
    }

    // Only this app's own return address is read, and a refusal is told as one (lib/authReturn.ts)
    const returned = readAuthReturn(result.url, redirectTo);
    if (returned.kind !== "code") {
      setBusy(false);
      if (returned.kind === "refused") setError(AUTH_RETURN_TEXT.refused);
      else if (returned.kind === "wrong_place") { setError(AUTH_RETURN_TEXT.failed); diagnose("google_return_wrong_place"); }
      else { setError(AUTH_RETURN_TEXT.unfinished); diagnose("google_return_no_code"); }   // for support: see lib/crash.ts
      return;
    }
    const authCode = returned.code;

    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(authCode);
    setBusy(false);
    if (exchangeError) {
      setError(AUTH_RETURN_TEXT.failed);
      return;
    }
    finish();
  }

  return (
    // the code, password and button stay above the keyboard on Android's edge-to-edge window too (pilot QA, 30 Nov)
    <KeyboardAware>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" testID="sign-in-scroll">
      <BrandLogo size={176} />
      <Text style={styles.heading}>Sign in</Text>
      {reason === "expired" && (
        <Text style={styles.notice}>Your session ended. Sign in again and you'll be back where you were.</Text>
      )}

      {apple && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={radius.md}
          style={styles.apple}
          onPress={busy ? () => {} : appleSignIn}
        />
      )}

      <Pressable accessibilityRole="button" accessibilityLabel={tr("Continue with Google")} style={[styles.secondary, styles.google, busy && styles.disabled]} onPress={google} disabled={busy}>
        <GoogleMark />
        <Text style={styles.secondaryText}>Continue with Google</Text>
      </Pressable>

      <View style={styles.divider}>
        <View style={styles.rule} />
        <Text style={styles.mutedSmall}>or</Text>
        <View style={styles.rule} />
      </View>

      {stage === "email" ? (
        <>
          <TextInput
            testID="email"
            accessibilityLabel={tr("Email address")}
            style={styles.input}
            placeholder={tr("you@example.com")}
            placeholderTextColor="#9a9a9a"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            inputMode="email"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || !email.includes("@") }}
            style={[styles.primary, (busy || !email.includes("@")) && styles.disabled]}
            onPress={sendCode}
            disabled={busy || !email.includes("@")}
          >
            <Text style={styles.primaryText}>Email me a code</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.muted}>{`We sent a code to ${ltr(email.trim())}. Type it here to sign in.`}</Text>
          <TextInput
            testID="code"
            accessibilityLabel={tr("Code from the email")}
            style={styles.input}
            placeholder="12345678"
            placeholderTextColor="#9a9a9a"
            value={code}
            onChangeText={(t) => setCode(cleanCode(t))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={CODE_MAX}
          />
          <Pressable
            testID="verify"
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || !codeReady(code) }}
            style={[styles.primary, (busy || !codeReady(code)) && styles.disabled]}
            onPress={verifyCode}
            disabled={busy || !codeReady(code)}
          >
            <Text style={styles.primaryText}>Sign in</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setStage("email")} hitSlop={8} disabled={busy}>
            <Text style={styles.link}>Use a different email</Text>
          </Pressable>
        </>
      )}

      {passwordMode !== "off" && <PasswordSignIn mode={passwordMode} onDone={finish} />}

      {busy && <ActivityIndicator style={styles.spinner} />}
      {error !== null && <AlertText style={styles.error} accessibilityRole="alert">{error}</AlertText>}

      {/* Discreet legal and help links (review, 4 Dec), the website's labels and pages (src/lib/legal.ts). Linking here
          arms check-legal-pages --gate: live builds stay blocked until the pages are final (staging builds warn). */}
      <View style={styles.legal} testID="sign-in-legal">
        <Pressable accessibilityRole="link" onPress={() => void openLegalPage(LEGAL.terms)} hitSlop={8} testID="sign-in-terms">
          <Text style={styles.legalText}>Terms of use</Text>
        </Pressable>
        <Text style={styles.legalDot} accessible={false}>·</Text>
        <Pressable accessibilityRole="link" onPress={() => void openLegalPage(LEGAL.privacy)} hitSlop={8} testID="sign-in-privacy">
          <Text style={styles.legalText}>Privacy policy</Text>
        </Pressable>
        <Text style={styles.legalDot} accessible={false}>·</Text>
        <Pressable accessibilityRole="link" onPress={() => router.push("/help")} hitSlop={8} testID="sign-in-help">
          <Text style={styles.legalText}>Help</Text>
        </Pressable>
      </View>
    </ScrollView>
    </KeyboardAware>
  );
}

/**
 * Email and password sign-in (E7; lib/passwordSignIn.ts).
 * - Staging: the "Staging test account" box, always open (automated tests and testers; staging can't email anyone).
 * - Store builds of the live app: a plainly labelled link that opens the same form. It is for the store-reviewer
 *   account, the only live account with a password; the help text says so. Errors never show Supabase's own text.
 * The testIDs are the same in both, so the automated flows keep working.
 */
function PasswordSignIn({ mode, onDone }: { mode: Exclude<PasswordSignInMode, "off">; onDone: () => void }) {
  const [open, setOpen] = useState(mode === "staging");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = passwordReady(email, password);
  async function go() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    let failure: { message?: string; status?: number; code?: string } | null = null;
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      failure = error ? { message: error.message, status: (error as { status?: number }).status, code: (error as { code?: string }).code } : null;
    } catch {
      failure = { message: "network" };
    }
    setBusy(false);
    if (failure) setError(passwordErrorText(failure, mode));
    else { setPassword(""); onDone(); }
  }
  if (!open) {
    return (
      <Pressable testID="password-sign-in-open" accessibilityRole="button" onPress={() => setOpen(true)} hitSlop={8}>
        <Text style={styles.link}>{PASSWORD_LINK}</Text>
      </Pressable>
    );
  }
  const staging = mode === "staging";
  return (
    <View style={staging ? styles.staging : styles.passwordBox}>
      <Text style={staging ? styles.stagingTitle : styles.passwordTitle}>{staging ? "Staging test account" : PASSWORD_LINK}</Text>
      {!staging && <Text style={styles.muted}>{PASSWORD_HELP}</Text>}
      <TextInput testID="staging-email" accessibilityLabel={staging ? "Test account email" : "Email address for password sign-in"} style={styles.input}
        value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
        textContentType="username" autoComplete="email" placeholder={tr(staging ? "test email" : "Email")} placeholderTextColor="#9a9a9a" />
      <TextInput testID="staging-password" accessibilityLabel={staging ? "Test account password" : "Password"} style={styles.input}
        value={password} onChangeText={setPassword} secureTextEntry textContentType="password" autoComplete="current-password"
        autoCapitalize="none" autoCorrect={false} placeholder={tr(staging ? "password" : "Password")} placeholderTextColor="#9a9a9a" onSubmitEditing={go} />
      <Pressable testID="staging-sign-in" accessibilityRole="button" accessibilityState={{ disabled: busy || !ready }}
        style={[styles.secondary, (busy || !ready) && styles.disabled]} onPress={go} disabled={busy || !ready}>
        <Text style={styles.secondaryText}>{staging ? "Sign in to the test account" : "Sign in"}</Text>
      </Pressable>
      {error !== null && <AlertText style={styles.error} accessibilityRole="alert">{error}</AlertText>}
    </View>
  );
}

const LEGAL = Object.fromEntries(LEGAL_PAGES.map((p) => [p.key, p.url])) as Record<(typeof LEGAL_PAGES)[number]["key"], string>;

const styles = StyleSheet.create({
  legal: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", columnGap: 10, rowGap: 4, marginTop: 28 },
  legalText: { fontSize: 13, lineHeight: 20, color: color.muted, textDecorationLine: "underline" },
  legalDot: { fontSize: 13, color: color.muted },
  google: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  staging: { marginTop: 12, padding: 14, gap: 10, borderRadius: radius.md, borderWidth: 1, borderColor: color.warnInk, backgroundColor: color.warnSoft },
  stagingTitle: { fontSize: 14, fontWeight: "700", color: color.warnInk },
  passwordBox: { marginTop: 4, padding: 14, gap: 10, borderRadius: radius.md, borderWidth: 1, borderColor: color.line2, backgroundColor: color.card },
  passwordTitle: { fontSize: 16, fontWeight: "700", color: color.ink },
  scroll: { flex: 1, backgroundColor: color.ground },
  // review 3 Dec: content starts near the top (logo first) instead of floating in the middle with empty space above
  page: { flexGrow: 1, padding: 20, paddingTop: 28, gap: 14, justifyContent: "flex-start" },
  heading: { fontSize: 28, fontWeight: "700", color: color.ink, marginBottom: 4 },
  notice: { fontSize: 15, color: color.warnInk, backgroundColor: color.warnSoft, borderRadius: radius.sm, padding: 12 },
  apple: { height: TOUCH + 4, width: "100%" },
  input: { borderWidth: 1, borderColor: color.line2, backgroundColor: color.card, borderRadius: radius.md, paddingHorizontal: 16, minHeight: TOUCH + 4, fontSize: 16, color: color.ink },
  primary: { backgroundColor: color.cedar, borderRadius: radius.md, minHeight: TOUCH + 4, justifyContent: "center", alignItems: "center" },
  primaryText: { color: color.onDark, fontSize: 16, fontWeight: "700" },
  secondary: { borderWidth: 1, borderColor: color.line2, backgroundColor: color.card, borderRadius: radius.md, minHeight: TOUCH + 4, justifyContent: "center", alignItems: "center" },
  secondaryText: { color: color.ink, fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.5 },
  divider: { flexDirection: "row", alignItems: "center", gap: 12 },
  rule: { flex: 1, height: 1, backgroundColor: color.line },
  muted: { fontSize: 14, color: color.muted },
  mutedSmall: { fontSize: 12, color: color.muted },
  link: { fontSize: 15, color: color.cedar, fontWeight: "600", textAlign: "center", paddingVertical: 12 },
  error: { fontSize: 15, color: color.danger },
  spinner: { marginTop: 4 },
});

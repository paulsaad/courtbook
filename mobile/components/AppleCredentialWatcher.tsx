import { useEffect } from "react";
import { Alert, AppState, Platform } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { signOutThisDevice } from "../lib/signOut";
import { APPLE_STOPPED, checkAppleCredential, type CredentialState } from "../lib/appleCredentialState";

const STATES: Record<number, CredentialState> = {
  [AppleAuthentication.AppleAuthenticationCredentialState.AUTHORIZED]: "authorized",
  [AppleAuthentication.AppleAuthenticationCredentialState.REVOKED]: "revoked",
  [AppleAuthentication.AppleAuthenticationCredentialState.NOT_FOUND]: "not_found",
  [AppleAuthentication.AppleAuthenticationCredentialState.TRANSFERRED]: "transferred",
};

/** A3 (#187): signs this phone out when Apple says the person stopped using Sign in with Apple here. Renders nothing. */
export function AppleCredentialWatcher({ os = Platform.OS }: { os?: string }) {
  const s = useSession();
  const userId = s.status === "signed-in" ? s.session.user.id : null;
  const identities = s.status === "signed-in" ? s.session.user.identities : null;
  useEffect(() => {
    if (!userId || os !== "ios") return;
    let running = false;
    let current = true;   // false once this account's effect is gone (signed out, switched): its late answers are ignored
    const check = () => {
      if (running) return;
      running = true;
      void checkAppleCredential(identities, {
        os,
        state: async (id) => STATES[await AppleAuthentication.getCredentialStateAsync(id)] ?? "unknown",
        stillSignedIn: async () => current && (await supabase.auth.getSession()).data.session?.user.id === userId,
        signOutHere: async () => { await signOutThisDevice(supabase.auth); },
        tell: () => Alert.alert(APPLE_STOPPED.title, APPLE_STOPPED.body),
      }).finally(() => { running = false; });
    };
    check();
    const sub = AppState.addEventListener("change", (a) => { if (a === "active") check(); });
    return () => { current = false; sub.remove(); };
  }, [userId, identities, os]);
  return null;
}

import { useState } from "react";
import { Alert } from "react-native";
import { supabase } from "../lib/supabase";
import { signOutThisDevice } from "../lib/signOut";
import { device } from "../lib/push/PushRoot";
import { connectivity } from "../lib/connectivityLive";
import { MenuGroup, MenuRow } from "./MenuRow";

/** O3 (plan §3.2): the one case where this phone cannot stop this account's notifications at once. */
export const OFFLINE_SIGN_OUT = "You're offline. Notifications for this account may still reach this phone until it's back online. Sign out anyway?";

/**
 * Sign out of this phone (Paul, 29 Dec: one tap from the main Profile page, its own row at the bottom; moved from
 * Settings, unchanged). This phone's notifications for the account end first (bounded to 3 s), then the sign-in; offline,
 * a confirmation says notifications may still arrive until the phone is back online. "Sign out of all devices" stays in
 * Settings.
 */
export function SignOutRow() {
  const [busy, setBusy] = useState(false);
  async function signOutNow() {
    setBusy(true);
    // O2 (plan §3.2): this phone's notifications for the account end first (bounded), then the sign-in
    await Promise.race([device.beforeSignOut(), new Promise((r) => setTimeout(r, 3_000))]);
    await signOutThisDevice(supabase.auth);
    setBusy(false);
  }
  function signOut() {
    if (busy) return;
    if (!connectivity.reachableNow()) {
      Alert.alert("Sign out while offline?", OFFLINE_SIGN_OUT, [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out anyway", style: "destructive", onPress: () => void signOutNow() },
      ]);
      return;
    }
    void signOutNow();
  }
  return (
    <MenuGroup testID="profile-signout-group">
      <MenuRow icon="signOut" label={busy ? "Signing out…" : "Sign out"} onPress={signOut} chevron={false} testID="profile-signout" />
    </MenuGroup>
  );
}

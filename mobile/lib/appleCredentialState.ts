/**
 * A3 (#187): when the person stops using Sign in with Apple for this app (Settings → Apple ID → Sign in with Apple →
 * Stop Using), or the Apple ID is gone, Apple reports the credential as REVOKED or NOT_FOUND. The app then signs this
 * phone out and says why. TRANSFERRED, an error, no answer or no Apple identity: nothing happens. Checked when the
 * account signs in or the app opens, and when the app comes back to the foreground. iOS only.
 *
 * The Apple user id is the `sub` of the account's apple identity (Supabase keeps it as identity_data.sub, and as
 * id on current servers).
 */
export type AppleIdentity = { provider?: string; id?: string; identity_data?: { sub?: string } | null };
export type CredentialState = "authorized" | "revoked" | "not_found" | "transferred" | "unknown";

export const APPLE_STOPPED = {
  title: "Signed out",
  body: "Sign in with Apple was turned off for this app on this iPhone, so you've been signed out. Sign in again to continue.",
};

export function appleUserId(identities: AppleIdentity[] | null | undefined): string | null {
  const a = identities?.find((i) => i.provider === "apple");
  return a?.identity_data?.sub ?? a?.id ?? null;
}

export type CheckDeps = {
  os: string;
  state: (appleUserId: string) => Promise<CredentialState>;
  /** Is the account that was checked still the one signed in here? Asked again after Apple answers, so a late answer
   *  about an account that has since signed out, or been switched for another, signs nobody out. */
  stillSignedIn: () => Promise<boolean>;
  signOutHere: () => Promise<void>;
  tell: () => void;
};

/** Returns true when it signed the phone out. */
export async function checkAppleCredential(identities: AppleIdentity[] | null | undefined, d: CheckDeps): Promise<boolean> {
  if (d.os !== "ios") return false;
  const id = appleUserId(identities);
  if (!id) return false;
  let s: CredentialState;
  try { s = await d.state(id); } catch { return false; }   // offline, simulator, Apple unavailable: never sign out on doubt
  if (s !== "revoked" && s !== "not_found") return false;
  if (!(await d.stillSignedIn().catch(() => false))) return false;
  await d.signOutHere();
  d.tell();
  return true;
}

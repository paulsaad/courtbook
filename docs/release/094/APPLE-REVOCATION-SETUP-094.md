# Apple token revocation: what Paul sets, where (Main, 20 Dec 2026)

**Why.** When someone who signed in with Apple deletes their MatchSlot account, Apple expects the app's server to
revoke that person's Apple tokens (App Store Review Guideline 5.1.1(v)). The code exists (`src/lib/apple/`, 0112).
It stays off until the server settings below exist. **Not needed for:** the Android closed test, or internal
TestFlight. **Needed before:** App Review of an iOS build (external TestFlight review or the App Store).

**Rule:** you type each value straight into Vercel. Never paste a value into chat, an email, GitHub or a document.
After you finish, tell me only "Apple settings saved on staging".

## The seven settings (Vercel → `courtbook-staging` → Settings → Environment Variables)

For each: **Add Environment Variable** → Key as below → Value → Environment **Preview** only → branch **staging-web**
→ tick **Sensitive** where marked → **Save**.

| Key | Where you get the value | Sensitive |
|---|---|---|
| `APPLE_CLIENT_ID` | **Already set** (both identifiers, 19 Dec). Leave it | — |
| `APPLE_TEAM_ID` | developer.apple.com → Account → **Membership details** → Team ID (10 letters/digits) | no |
| `APPLE_KEY_ID` | developer.apple.com → Certificates, Identifiers & Profiles → **Keys** → the key with "Sign in with Apple" enabled (the one you used for Supabase on 19 Dec, A3) → Key ID (10 characters) | no |
| `APPLE_SIGNIN_KEY` | The `.p8` file you downloaded when that key was created. Open it in Notepad, copy **everything** including the `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` lines | **yes** |
| `DELETION_INTENT_SECRET` | Make a new random value (below) | **yes** |
| `APPLE_TOKEN_KEY` | Make another new random value (below), different from the previous one | **yes** |
| `APPLE_TOKEN_KEY_ID` | Type `k1` | no |

**If you no longer have the `.p8` file:** Apple lets you download it only once. In **Keys**, create a new key, tick
**Sign in with Apple** → Configure → primary App ID `app.matchslot.mobile` → Save → Continue → Register → **Download**.
Use its new Key ID. The old key keeps working for Supabase sign-in; nothing else changes.

**Making a random value (Windows PowerShell),** once per value:

```
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

It prints 44 characters ending in `=`. Copy it into Vercel, then close PowerShell. Do not save it anywhere else.

## Then (Main, with your GO)
1. Redeploy the staging website (same code, picks up the settings), as for A2.
2. Read-only check: `POST /api/account/apple-delete` without a sign-in answers **401** (503 = still not configured).
3. Your iPhone test (separate GO), with a throwaway Apple ID: sign in with Apple → Profile → Delete my account →
   confirm with Apple. **Pass:** iPhone Settings → [your name] → Sign-In & Security → Sign in with Apple no longer lists
   MatchSlot (DEVICE-ACCEPTANCE row I10).

Production gets its own values later (production project, `app.matchslot.mobile` only), with its own GO.

**Undo:** delete the variables and redeploy; revocation switches off again, deletion keeps working without it.

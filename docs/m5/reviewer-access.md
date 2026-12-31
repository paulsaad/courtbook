# E7: store-reviewer access (built; account not created)

What the app now does (JavaScript only; no native change, no database change):
- **Sign-in screen, live app:** a plainly labelled link, "Sign in with a password", under the email-code form. Tapping
  it opens an email and password form with the text "For accounts that CourtBook has given a password, such as app
  reviewers. Players sign in with an email code, Google or Apple."
  - It is always shown in the live app: never hidden (Apple 2.5.19), and never behind a build switch that a later
    over-the-air update could drop (Google requires the credentials to work at all times).
  - Errors are fixed texts. Supabase's message is never shown, and neither is whether an address exists.
  - The form only signs in: it never creates an account and never sends email.
- **Staging app:** the same component, shown as the "Staging test account" box as before (same testIDs, so the
  automated flows are unchanged).
- **Deleting the reviewer account:** when deletion asks for a recent sign-in, the code step also offers "I sign in
  with a password". The password confirms instead of the code: a fresh sign-in of the same address. The database's
  10-minute rule decides, as before. Accounts without a password get "That email and password don't match." and
  nothing changes.

Code: `mobile/lib/passwordSignIn.ts`, `mobile/app/sign-in.tsx`, `mobile/lib/accountClosing.ts` (`passwordAndClose`),
`mobile/components/DeleteAccount.tsx`.
Tests: `mobile/__tests__/passwordSignIn.test.tsx`, `mobile/__tests__/deleteWithPassword.test.tsx`.

## Password sign-in and the live Auth settings (review 29 Nov)

The review asked whether ordinary users can create unintended password accounts or bypass registration and
eligibility. The findings below come from the code and the recorded live settings. The live dashboard itself has not
been read; step 1 below does that.

| Question | Finding |
| --- | --- |
| Does the app create accounts with a password? | **No.** Neither the app nor the website calls `signUp` (checked); the new form only calls `signInWithPassword` |
| Can someone make a password account anyway? | **Yes, as already today, without the app.** Supabase's Auth API accepts a password sign-up with the public key, and lets any signed-in user set a password on their own account. "Allow new users to sign up" must stay on, because a first email-code, Google or Apple sign-in creates the account; Supabase has no separate switch for passwords |
| Can such an account claim someone else's address? | **Not while "Confirm email" is on.** A password sign-up must then enter the emailed code. Live sends the "Confirm signup" email on a new address's first sign-in (`code-only email sign-in`, 21 Nov), which Supabase uses only with confirmation on. **Check it in step 1** |
| Does it bypass eligibility? | **No.** Every new auth user gets the same profile (`handle_new_user`, 0001). The 18+ confirmation (0080, `require_age_confirmation`), community-rules acceptance, roles (admin-only) and row-level security are enforced in the database for every account, whatever the sign-in method |
| What does #125 change, then? | Only that a password account can sign in **through the app's screen**. Without the form it could already sign in through the API |
| A server-side restriction to the reviewer account? | Not needed for the points above, and not built. Supabase's password-verification hook is limited to the Teams and Enterprise plans |

## Before the first submission (Paul; nothing here is done by code)

1. **Read-only checks on the live project** (Supabase → Authentication → Sign In / Providers). Change nothing; write
   down what you see:
   - Email provider on.
   - "Allow new users to sign up": on (it must stay on; see the table above).
   - **"Confirm email": on.** If it is off, tell Claude before the reviewer account exists: password sign-ups through
     the API could then use an address without proving it.
   - "Secure password change" (asks for a recent sign-in before a password is changed): note whether it is on.
   - The minimum password length, and whether leaked-password protection is on.
2. **Create the account:** Supabase (live project) → Authentication → Users → Add user → Create new user:
   - email `review@<domain>`, a mailbox you control;
   - a random password of 24+ characters from your password manager;
   - "Auto Confirm User" ticked.

   The password goes only into the password manager and the two store forms, never into chat or a file.
3. **Prepare it** in the live app: sign in with the password, then:
   - confirm 18+ and accept the rules;
   - leave it as a **player** (never staff or admin);
   - book one future slot and join or post one game at the review club (a fictional club, published only for the
     review, or the demo club while it is visible).
4. **Enter it** in App Store Connect (App Review Information → Sign-in required) and in Play Console (App content →
   App access → "All or some functionality is restricted"), with the notes from the store launch document.
5. **After each review:** change the password, update both forms, and re-create the account if a reviewer deleted it.

Not built, and optional: restricting password sign-in to this one account on the server. Supabase's password
verification hook is available only on the Teams and Enterprise plans.

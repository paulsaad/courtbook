# The pending-deletion screen on Paul's phones: staging action `deletion_test` (29 Dec)

After release A is on the phones and before the gate. Staging only; one throwaway account. Never a real account.

1. **Paul, on the phone, staging app:** sign out, then sign in with your own address with `+deletion-test` before the @
   (`name+deletion-test@…`; the code arrives in your usual inbox). Accept the rules. Book nothing, join nothing.
2. **`check`** (read only): prints the account's 8 characters and "used elsewhere: nowhere".
3. **`request`**, on its own GO. Close and reopen the app: the pending screen appears.
4. **Paul:** look at the screen in English and Arabic, then "Keep my account": the app is back to normal.
5. **`remove`**, on its own GO: the account and every trace of it are gone.

If "Delete my account now…" is confirmed by mistake, only the throwaway account closes; the automatic processing then removes
it, and `remove` refuses to interfere. If nobody does anything, the same happens after 24 hours.

Inputs, Actions → Staging database, branch `int/pilot-26nov-staging`: action `deletion_test`; evidence `check`, `request`,
`keep` or `remove`. All but `check` also need confirm_ref (staging's ref), accounts (the 8 characters) and authorize
(`deletion test request <8 characters> on staging`, likewise for the others).

It refuses: a file of the account in Storage (removing the account would leave it behind); another database; no such account, or two; an account older than 7 days (request), never signed in, with any role
but player, with an Apple sign-in, or whose id occurs in any booking, game, message, review, block, payment or staff record.
Tests: `supabase/tests/ops/deletion_test.sh`.

**Stage attestation:** run it only after release A's app update is published: a staging run in between would be the newest run
the update gate looks at.

# Who could be in the 24 hours once the gate is on

- c6.1 cannot make a 24-hour request: it never calls `request_account_deletion`. Nor does the staging app today (its option is off).
- The staging website offers it to one group only: accounts with an Apple Hide My Email address whose sign-in is older than
  10 minutes. A closed tester with such an address who uses the website could therefore enter it, also after 0175.
- `s18_accounts` (read only) counts both: who is in it now, and how many could.

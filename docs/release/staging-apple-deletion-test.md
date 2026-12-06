# Staging: Apple account deletion (revocation), test pack (prepared 5 Dec; nothing configured)

Apple requires an app that offers Sign in with Apple to revoke the user's tokens when the account is deleted. **The
App Store submission is blocked until this passes.** Staging acceptance of 0.7.0 is not blocked. Each step below needs
Paul's approval. Secrets go only into Vercel, typed by Paul; never in chat or the repository.

## 0. Preconditions
| # | Check | How |
|---|---|---|
| P0 | **G2 accepted again**: the deletion worker runs permanently on staging. Apple deletions complete through it | `staging-g2-deletion-worker.md` R0–R3 |
| P1 | Sign in with Apple works on `app.matchslot.mobile.staging` | done 3 Dec (AP0/AP2/AP3/AP6/AP8/AP10, iPhone 11) |
| P2 | 2 or 3 **disposable Apple Accounts**, never Paul's personal one; the iPad or a borrowed device preferred | Paul |
| P3 | The Sign in with Apple **key** (`.p8`), its **Key ID**, the **Team ID** | Apple Developer, Paul |

## 1. Configuration on staging only (Vercel, `courtbook-staging`, Preview, branch `staging-web`)
1. Add, as **sensitive** variables:
   - `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_SIGNIN_KEY` (the `.p8` contents);
   - **`APPLE_CLIENT_ID` = `app.matchslot.mobile.staging`**, and nothing else (`app.courtbook.*` is superseded);
   - `DELETION_INTENT_SECRET`: 32 random bytes or more, new for staging;
   - for 0112 (deletion from the website or Android): `APPLE_TOKEN_KEY` (`openssl rand -base64 32`) and `APPLE_TOKEN_KEY_ID` = `k1`.
2. **Read `APPLE_CLIENT_ID` back** on the variables page. It must be exactly `app.matchslot.mobile.staging`. The check in step 3 cannot detect a wrong value.
3. Redeploy the **same** `staging-web` commit (no code change). Not during a worker observation hour. Then run `deployed_accept` with `worker_expected` = `active`.
4. **Configured check** (PowerShell, read only):
   `curl.exe -s -X POST -w " %{http_code}" https://staging.matchslot.app/api/account/apple-delete`
   - expected: `{"error":"not_authenticated"} 401`;
   - `503 not_configured` means a variable is missing.
5. **App switch, staging only:** `EXPO_PUBLIC_APPLE_DELETION=1` and, for 0112, `EXPO_PUBLIC_APPLE_TOKEN_CAPTURE=1`, in the `staging` profile only.
   - It goes through an activation PR (Aux); `appleDeletionOff.test.ts` keeps refusing live and pilot.
   - Delivered as an OTA to channel `staging` if Aux confirms a JavaScript-only change on runtime 0.7.0; otherwise a new iOS build.

## 2. Device tests (iPhone, staging build or update)
| # | Do | Expected | Record |
|---|---|---|---|
| E1a | New disposable Apple ID: sign in with Apple → Profile → Delete my account → confirm with Apple | "closed"; iPhone Settings → [name] → Sign in with Apple no longer lists MatchSlot Staging; no `appleRevokeFailed` in Sentry | time, screenshot of the Apple ID list |
| E1b | Second account: Delete → cancel Apple's sheet → email-code fallback | closed with revocation "skipped"; `appleRevocationSkipped` in Sentry; the closed message explains Stop Using | time |
| E1c | An account signed in more than 10 minutes ago: Delete without confirming | refused `reauth_required`; Apple not contacted | |
| E1d | Confirm with a **different** Apple ID than the account's | `wrong_apple_account`; nothing closed | |
| R1 | (0112) Sign in with Apple on the iPhone (token captured), then delete that account **from the website** | the worker revokes it within its run; Apple ID list no longer shows the app | worker run time |
| R2 | (0112) Same from Android | same | |
| R3 | (0112) Capture paused (`supabase/recovery/0112_pause_capture.sql`, not run without approval) | new sign-ins store nothing; E1 unchanged | |

Afterwards, read only:
- `apple_0112_postcheck`: P7 `0 overdue`; P8 counts as expected;
- `m86_worker_check` with `active`: no deletion needing attention.

## 3. Undo
- Remove `APPLE_*` and `DELETION_INTENT_SECRET` from Vercel staging, then redeploy. The routes answer 503 again, and the app's Apple path falls back to email-code deletion.
- Switch the app off with the next staging OTA.
- Stored tokens: the 72-hour retention sweep deletes them; the pause script stops new ones.

## 4. Production (later, separately approved)
1. The same variables with `APPLE_CLIENT_ID` = `app.matchslot.mobile`, and a **different** `APPLE_TOKEN_KEY`.
2. The Sign in with Apple capability verified on `app.matchslot.mobile`.
3. One TestFlight E1a against live, with one disposable Apple ID.
4. Then the activation PR for the store build.

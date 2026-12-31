# Website: final qualification and review (WS4, 13 Dec)

Nothing is merged or deployed. These are the heads reviewed:
- the 0.9.0 website: #441 `6c1b7da5`, with this branch's tests;
- the 0.8.0 line on int `e7209cba`: #450 and #451.

## 1. #450 (staging-only sign-in for the synthetic device accounts) and #451 (0.8.0 website, no online payment offered while off)

| PR | Head | CI | Local |
|---|---|---|---|
| #450 | `a7b409b8` | all green: browser-journeys, database-regression, stage-compat ×3, web ×2, checks ×2, layout ×2 | vitest 190 files, 2301 passed, 1 skipped (as before); tsc clean. The route inventory test failed at first, because the new page was not in the monitoring route list; it now passes |
| #451 | `adbb8f4e` | all green (same set) | vitest 189 files, 2300 passed |

### Security review of #450 (WS3 of 12 Dec)

| Property | How it holds | Verdict |
|---|---|---|
| Production can never offer it | `testAccountLoginAllowed()` needs **all** of these, otherwise `notFound()` and a uniform refusal: flag `STAGING_TEST_ACCOUNT_LOGIN` exactly `on`; the Supabase URL is `https://` on the staging host; `SITE_URL` is not the production origin | ok, fails closed |
| No bypass | Supabase Auth's normal `signInWithPassword`. The same session, RLS and database rules as any sign-in. No service key, admin API or embedded credential | ok |
| Only the synthetic accounts | `isTestAccountEmail`: `…@courtbook.test` only, refused before Supabase is called | ok |
| No enumeration | One answer ("Couldn't sign in.") for every refusal: flag off, a wrong address, a wrong password, a banned account | ok |
| Password exposure | The password is passed to Supabase and nowhere else. Monitoring sends no request body (`monitoring.ts`: method and normalised path only). It is not echoed in the form state | ok |
| Redirect | `safeNextPath` (same-origin paths only) | ok |
| CSRF | Next.js server-action origin check | ok |
| Brute force | Supabase Auth's rate limits apply. Through a server action, Supabase sees the website's addresses, not the visitor's, so its per-IP limit is weaker here. The fixture password is `STAGING_DEVICE_PASSWORD` (Paul's secret; high entropy recommended). The accounts exist only during a device session and are banned, then deleted, by the retirement | **acceptable for staging**; add an app-side throttle if it is ever needed beyond device sessions |
| Exposure surface | The same as Supabase's own password endpoint on staging, which already accepts these accounts with the public anon key. #450 adds no capability that does not exist there | ok |

**Setting it (Paul, when authorized):** `STAGING_TEST_ACCOUNT_LOGIN=on` in the courtbook-staging Vercel project, in the
environment that serves `staging-web` **only**. Not "Preview": previews of other branches also point at staging. Turn it
off again after the device session.

## 2. Every route, as every kind of person (new: `supabase/tests/club090/route_matrix.sh`)

Real build (`next build` + `next start`) against a copy of club090 behind the local API. 63 pages × 7 roles (nobody signed in, a player, Cedars' receptionist, manager and owner, another club's receptionist, a platform admin) = **441 answers, 10 checks, all ok** (`ROUTE MATRIX: PASS`).

| Check | Result |
|---|---|
| I1 no 5xx anywhere | ok |
| I2 nobody signed in never gets a page that needs a sign-in; I2b every such redirect ends at /login | ok |
| I3 a non-member never gets a club's workspace page | ok (§2.1 for the platform admin) |
| I3b every workspace page answers each of its club's members: no error; redirects stay inside | ok |
| I4 admin pages: admin content only for the platform admin; I4b the admin gets every admin page | ok (`/admin/monitoring` exists on the staging website only: 404 here, by design) |
| I5 a Cedars-only customer phone appears only in Cedars' pages, for its members | ok; I5b the marker is real (it appears for members) |
| I5c a platform admin's read of a club's desk calendar is recorded | ok (`admin_support_access` +1) |

**Method note.** A page that has started streaming cannot change its HTTP status. Next.js then answers 200 and performs the
redirect or the "not found" inside the page. The matrix reads both forms (the refresh meta element, the RSC markers) and
the 0.8.0 desk's "You are not staff at …" refusal. A plain status check would have counted those pages as open.

### 2.1 Observation for Paul (O-W1, no change made)

**D-A1 gives platform admins read-only access to club operational records.**
- On the website that is the 0.8.0 desk calendar, payments and settings of any club, customer phones included. Each read is recorded in `admin_support_access` (0125).
- The 0.9.0 workspace pages (bookings, customers, money, team, setup) are for the club's members only, admins included.

Both are what the decisions say. If Paul wants admins to stop seeing customer phones on the 0.8.0 calendar, that is a new decision (a small change to `desk_bookings`' contact join).

## 3. Privacy, role changes, failed requests, session expiry

| Situation | What the website does | Evidence |
|---|---|---|
| Role removed or demoted while a private page is open | Wipes what is shown and says why. A changed rank renders the page again. Checked on opening, back/forward restore, tab return, focus, every minute | `CustomersView.guard.test.tsx` G1–G9, `BookingsView.guard.test.tsx` H1–H6; portal P2-R1..R5 |
| Another account signs in in the same browser | Answers tagged with another account are dropped and everything is wiped | G5, H4 |
| Late, overlapping or superseded answers | Numbered requests; only the latest counts | G1–G3, H1–H2 |
| A failed request or an unreachable check | Changes nothing shown; the next answer is still judged (G9). A server read that fails means not a member: the page fails closed (memberOf) | G9; `failedReads.test` |
| Session expired | The next check or action finds no user, so it is treated as access lost (wiped). Navigation goes to /login (I2) | memberOf, I2 |
| Search terms | Never in the address, cookies, storage or history | portal P2-B0..B6 |
| Every permission | Enforced by the database, not the page | `db_enforcement.sh` (127 functions × 3 callers, 18 tables), `access_matrix.sh` (590 calls) |

## 4. "Online payment" while it is off (website)

`src/lib/payments/onlineReady.ts`: `REAL_PROVIDERS = []`, so `realOnlinePaymentReady()` is false and `onlinePaymentOff()` is true.

| Place | Wording while off | Test |
|---|---|---|
| Club page payment line (a real club in `fee_online`) | "Online payment not available" | `onlineReady.test.ts`, `courtPrice` tests |
| Booking panel and sheet | `ONLINE_PAYMENT_UNAVAILABLE`: "Online payment for this club isn't available at the moment. Book at the club's desk or contact the club." The slot is `blocked`, so there is no "Reserve and pay" | PlayerGrid and BookSheet tests (#441, #451) |
| `/api/pay/start` | refuses: `payments_not_configured` ("Online payment isn't available at the moment. Try again later or book at the club's desk.") | `startFlow` tests |
| Staff overview | "Recorded at the desk only. Online payments are off." | page |
| Payouts | "Recording payouts is switched off for the pilot (online payments are off). Nothing was recorded." | `payouts_disabled` |
| Owner nav "Online payments" | the history page of online payments (empty while off); offers no payment | — |

On staging the preflight of every 0.9.0 migration also refuses while any non-demo club is `fee_online`, or any real online payment exists in the last day (`c090_*_preflight.sql`).

The app's wording (#448 for 0.8.0, p7 for 0.9.0) is Aux's half.

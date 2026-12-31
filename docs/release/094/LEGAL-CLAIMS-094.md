# Legal statements against actual behaviour (Main, 19 Dec)

**Scope.** The interim text on `next/094-legal-interim` `b2238bd4`, checked against:
- the website and database at staging stage 0161 (W15);
- the accepted closed-test app `46adeeb8`.

**Method.** The automated ties already in CI are kept and not repeated here:
- `src/app/legal.test.tsx` (26 tests): permissions read from `mobile/app.json`, enforced periods read from migrations, contact address, no unmarked durations;
- `docs/m5/privacy-evidence.md` (claim-by-claim, 23 Nov–19 Dec).

This document re-checks the claims that changed since then, the ones most likely to drift, and the closed-test build.

## Findings
| # | Statement | Finding | Action |
|---|---|---|---|
| F1 | Deletion page: "refunds already owed to you are still paid" | **Inaccurate.** Nothing is paid through MatchSlot: `onlineReady` is off for every real club, and the privacy and terms pages say so | Removed in `b2238bd4`; a test forbids refund wording there |
| F2 | Terms: "governed by the law of [to be confirmed with counsel]" | A placeholder in published text | Left out until counsel names a law (D3) |
| F3 | Privacy: push "the app registers the phone …" | True for builds with push on. The **closed-test build never registers** (`pushOn()` false on channel `closedtest`) | Correct as a general statement. The closed-test store declarations already say no push data (Aux) |

## Re-checked today (true)
| Statement | Evidence |
|---|---|
| Uploads limited to 10 an hour; upload times kept one day | 0101 `claim_photo_screening`: deletes rows older than 1 day, refuses at ≥10 in the last hour |
| Screened copy ≤640 px; stored photo 256 px; original discarded; refused or unchecked photo not stored | `screeningCopy`, `processPhoto`; `equivalence.test.ts`, `sentEquivalence.test.ts`, `photo_formats.mjs` (19 Dec) |
| Up to 10 areas, up to 50 favourite clubs, deleted with the account | 0088 `too_many_areas`; 0087 `>= 50`; both `on delete cascade` from `profiles`, which cascades from `auth.users`; `club_favourites.sh` F11 |
| Coach link code stored scrambled, expires after 72 hours | 0159: `sha256` of the code; `link_expires_at = now() + 72 hours` |
| 18+ answer with when and where (app or website), nothing else | 0080: `age_confirmed_at`, `age_confirmed_via in ('web','app')` |
| Coach application: verified email and 18+ checked; decision emailed | 0159 `submit_coach_application` (`email_not_confirmed`, `age_not_confirmed`); 0160 `coachEmail` decision mail |
| Booking-note text erased 400 days after the booking ends | 0141 purge, run by `club_retention_maintenance` in the deletion worker (`vercel.json` schedule, four times an hour) |
| Push device record deleted after 90 days without check-in; delivery records after 7 days; no sending after 30 days | 0135 `push_maintenance`, in the same worker; `legal.test.tsx` ties the numbers |
| Signing out removes the phone from the account | `mobile/lib/push/device.ts`: on sign-out a forget is stored and sent (`forget_push_device`, no session needed) |
| A deleted chat message is removed for everyone | 0042 `delete_match_message`: body emptied, `deleted_at` set |
| No game-alert emails are sent | No sender exists in `src/lib` or `src/app/api` |
| Camera only when the person chooses to take a profile photo | `photoPicker.takePhoto`: `requestCameraPermissionsAsync` at the tap. The closed-test app.json wording equals the page's; `legal.test.tsx` was run with the closed-test app.json (26/26) |
| Deletion within the 30-day aim | The deletion worker runs four times an hour (`vercel.json`, `.github/workflows/deletion-retry.yml`) |
| Contact address | `CONTACT_EMAIL` = `SUPPORT_EMAIL` = `matchslot.contact@gmail.com` (website and app, 19 Dec) |
| The legal site serves only the four pages | `legal_site/run.sh` 9/9; every other path → `/support` |

## To recheck at production launch (not the closed test)
- **Push on for a store build:** the store declarations change (device ID linked, push token).
- **Sentry:** the "approximate location" item stays until Sentry's location inference is switched off and a report is checked.
- **Test data:** "staging test data deleted before launch" may be said only once the deletion is scheduled.
- **Online payments:** if they are ever enabled, the "nothing is paid through MatchSlot" statements on privacy, terms and deletion must change first.

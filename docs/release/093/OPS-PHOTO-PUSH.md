# Photo screening and push: operational readiness (Main, 19 Dec)

Nothing has been activated. Both features stay off on staging until Paul gives a GO for each one, after the follow-up
(s12.1, W13) is deployed.

## 1. Photo screening

### Admin endpoint `/api/admin/photo-screening`

The endpoint is in follow-up commits `f1e09d24`, `5df9b8c5` and `09f9fd37`. Its tests are `route.test.ts`, 10/10.

| Requirement | How it is met | Test |
|---|---|---|
| Admin only | `rpc is_admin`. Anyone else gets 404, never cached | signed out, a player, another site → the same 404, nothing tried |
| Unauthorized cross-site use | `Sec-Fetch-Site` must be `same-origin` or `none`, otherwise 404 | cross-site → 404, no Google call |
| Rate limit | Each probe first takes `claim_photo_upload` (10 per hour per admin) and then a unit of the shared 500-per-day cap. Errors are reported as `rate_limited` or `limit_unavailable` | over the limit → no unit and no call |
| Concurrent probes | Each takes its own claim and unit. One call each, no retry | each concurrent probe claims and takes its own unit (the database serialises them); none is retried |
| No credential disclosure | Returns codes only (`set`, `present`, `ok`, `<reason>`), never a token, key, audience or address | no setting, token or OIDC token appears in any answer, whatever the outcome |
| No uncontrolled cost | Each probe is 1 image × 1 feature (SafeSearch), inside the existing caps. Paul sets the Google-side quota (10 per minute) and budget | the counter is checked before the call |

### Automated configuration check

A plain GET reads Vercel's settings (`settings: set|off|invalid`) and Vercel's OIDC token (`oidc_token`), and tries
the Google federation (`federation: ok|<why>`). It reports `ready: true` only when all three pass. This replaces
re-entering or reading any setting. Cloud Shell's read-only report (`GCLOUD-READONLY-CHECK.md`) is needed only if
`federation` is not ok.

### Functional screening

| Case | Coverage |
|---|---|
| Accepted | Acceptance images `pass-*` are processed to 256 px and sent for screening at ≤640 px (`acceptanceImages.test.ts`). On staging, step P5 uploads `pass-court.jpg` and it is published |
| Rejected | `refuse-*` files (not an image; a GIF **posted directly to the route**) are refused before Google is called. Chosen in the website or the app, a GIF or HEIC photo is first turned into a still JPEG on the device (a GIF: its first frame), so it is accepted and screened like any photo (Paul, 19 Dec). A real SafeSearch *likely/very likely* rejection cannot be produced safely with a real image, so it is covered by the stub tests in `screening.test.ts`: every category and threshold; the photo is not stored; the existing photo is kept |
| Unavailable | Google error, timeout or missing configuration → 503 `screening_unavailable`. Nothing is stored and the existing photo is kept (stub tests). The installed s12 app tells the two 503s apart by their exact sentences, which are unchanged |

### Pause, cleanup, failed replacement (database photo suites, CI)

| Safeguard | Evidence |
|---|---|
| Emergency pause | `0111_pause_photo_uploads.sql` refuses every upload at once, and no call reaches Google. Tested by the paused route test and `ProfilePhoto.paused.test.tsx` |
| Storage cleanup | A refused or failed upload leaves no object. A removed photo's object is deleted. Account deletion hides the photo at once, then deletes it (photo suites in `supabase/tests/photo`, in database-regression) |
| Failed replacement | The new version becomes current only after the object is stored and screened. On any failure the previous version stays current (route tests; website `ProfilePhoto` keeps the current photo) |
| Successful upload needs no admin action | There is no moderation queue since 0117. A photo that passes is published at once |

### Activation, each step its own GO (unchanged from 18 Dec)

- **P3** — with uploads paused, the website says photos are paused.
- **AUTH-PH1** — resume uploads: `0111_resume_photo_uploads.sql`.
- **P5** — upload a `pass-court.jpg`; Vision Metrics shows 1 request; then remove the photo.
- **P6** — test on both phones.
- **Rollback** — the pause SQL.

## 2. Push

### Fault coverage (CI, isolated databases; no delivery anywhere)

| Fault | Test |
|---|---|
| Volume | `push_volume` V1: 300 accounts, 1–3 devices each, 2,000 notices → 4,056 jobs. Each run finishes in under 0.6 s |
| Retries | D3, V2: transient failures retried at 1, 5, 15 and 60 minutes, up to 5 attempts. Never dropped, sent once |
| Expired tokens | D4, V2: `DeviceNotRegistered` disables the device, which then gets nothing more |
| Duplicates | V4: a notice prepared twice → one job per device |
| Partial failures | V2: a batch with mixed per-message results; each message is handled on its own |
| Invalid credentials | V3: Expo answers 401, or `InvalidCredentials` / `MismatchSenderId` / `InvalidProviderToken`. **Fixed in `04084144`:** these were permanent, so a key mistake silently lost alerts. They are now transient: retried, and reported to Sentry as `pushSendFailed:<code>` on every run |
| Network interruption | D3: Expo unreachable → the alerts wait and are sent once later |
| Account switch and sign-out | V5: sign-out calls `forget_push_device`, and the next owner registers. The old owner gets nothing on that phone. Without the forget step, registration is refused (`installation_bound`) |
| Emergency stop | D6: `push_delivery off` → the next run hands out nothing |

### Silent-failure detection

| Silent failure | Detection |
|---|---|
| The tick skips because the Vault secret is under 32 characters or the address is not exact | **Fixed in this follow-up:** `push_switch_on` now refuses unless the Vault values are usable by the tick. `push_switch_status` prints `secret_32_or_more`, `address_shape_ok` and the host as booleans, never the values. Test: `.github/tests/push-switch.test.sh` 7/7; the previous script turned push on with a 31-character secret |
| The route refuses the tick (secret mismatch with Vercel), or the route is down | `push_health.unsent_2min > 0` (alerts waiting more than 2 minutes). `push_switch_status` now prints `push_health` |
| Credentials revoked at Apple, Google or Expo | `pushSendFailed:InvalidCredentials` (and others) in Sentry; `push_health.failed_24h` after 5 attempts |
| Tokens dying in bulk | `push_health.disabled_24h` |
| Receipts not checked | `push_health.receipts_unchecked` |

### Activation and emergency stop

The read-only B1 SQL is now built into the switch.

1. Run `push_switch_status`. You should see `push_delivery: off`, s11 complete, schedule active 1, both secrets
   present, `secret_32_or_more=true address_shape_ok=true host=staging.matchslot.app`, and `push_health` all 0.
2. GO **AUTH-P1** → `push_switch_on`, with authorize `turn push delivery on on staging`.
3. Checks V1–V5 on the phones, as already planned: one alert per notice, lock-screen text, Lessons switch, account
   switch, emergency stop.
4. Watch for 24 h: `push_switch_status` → `unsent_2min=0`, `failed_24h` only for removed devices.
5. **Emergency stop at any time:** `push_switch_off`. No phrase is needed and it is always allowed. The next tick sends
   nothing, and queued alerts expire after 24 h.

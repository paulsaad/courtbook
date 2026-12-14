# 0.9.0 independent review index (for ChatGPT) — Aux, 15 Dec (WS15)

Source only, at immutable commits. No summaries beyond one line per item; test totals are not repeated here.

- **App code:** `9a55ea8648980fd9d4e5dda74cd7e9624477aa07` (the reviewed app code). Later commits change tests only: `cf78c320` (Jest teardown), `mobile/` tree `7d86a06e`.
- **Release tooling and tests:** `56b8ca01c01d5e1c0102ef5df62ebff76e884ef6`.
- **Integrated candidate and backend:** Main's rc1 #484 `3e72d1157072b0fd251ca07d3471e0d843b398cc` (drafts `8e2f2d37`, migrations `c986c569`, src `2f2db907`).

Suggested order:
1. Sections 10–11, the release checker and the contract; this is the change since the last review.
2. Then 1–3, booking and money.
3. Then 4–7, authorization and the staging-only mechanism.

How to check the checker itself:
- `CONTRACT_REF=56b8ca01 bash scripts/release/release-verify.sh <candidate> drafts --integrated`.
- `bash scripts/release/release-gate-controls.sh --with-fp`: each planted defect must be refused; the two genuine states must pass.

## 1. Booking and price acceptance

| What | Source (immutable) |
|---|---|
| sameMoney: accepted quote = recorded | [`mobile/lib/reserve.ts#L8`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/reserve.ts#L8) |
| reserve(): the one write, token, retries | [`mobile/lib/reserve.ts#L116`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/reserve.ts#L116) |
| readAnswer(): the server's answer, nothing assumed | [`mobile/lib/reserve.ts#L80`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/reserve.ts#L80) |
| server: reserve_quoted (quote checked in the transaction) | [`supabase/migrations/0133_legacy_booking_expand.sql#L279`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/migrations/0133_legacy_booking_expand.sql#L279) |

## 2. Idempotency and recovery

| What | Source (immutable) |
|---|---|
| submit(): one unresolved attempt; stored before sending | [`mobile/lib/pendingReservation.ts#L282`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/pendingReservation.ts#L282) |
| check(): lookup by token, quiet time, settle | [`mobile/lib/pendingReservation.ts#L383`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/pendingReservation.ts#L383) |
| ownerBoundLookup(): only the attempt owner's session reads | [`mobile/lib/pendingReservation.ts#L582`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/pendingReservation.ts#L582) |
| findByToken(): owner-filtered read | [`mobile/lib/reserve.ts#L195`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/reserve.ts#L195) |

## 3. Financial recording (desk)

| What | Source (immutable) |
|---|---|
| beginPayment(): durable record before the send | [`mobile/lib/desk/payments.ts#L130`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/payments.ts#L130) |
| recordPayment(): same draft id = server replay | [`mobile/lib/desk/payments.ts#L209`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/payments.ts#L209) |
| durableRead(): damage is never 'absent' | [`mobile/lib/desk/durableStore.ts#L66`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/durableStore.ts#L66) |
| server: record_reception_payment (request id, seen balance) | [`supabase/drafts/0141_club_money.sql#L221`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/drafts/0141_club_money.sql#L221) |
| server: void_reception_payment | [`supabase/drafts/0141_club_money.sql#L268`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/drafts/0141_club_money.sql#L268) |

## 4. Club switching and authorization

| What | Source (immutable) |
|---|---|
| resolveClub(): fresh memberships only | [`mobile/lib/desk/access.ts#L37`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/access.ts#L37) |
| deskScope(): cache key = account + club | [`mobile/lib/desk/access.ts#L49`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/access.ts#L49) |
| offers(): UI by rank (the server decides) | [`mobile/lib/desk/access.ts#L22`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/access.ts#L22) |
| DeskProvider: scope per account, club, rank | [`mobile/lib/desk/context.tsx#L158`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/context.tsx#L158) |
| server: require_club_rank | [`supabase/drafts/0140_club_roles.sql#L158`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/drafts/0140_club_roles.sql#L158) |

## 5. Staff revocation

| What | Source (immutable) |
|---|---|
| server: my_clubs (current memberships) | [`supabase/drafts/0153_club_onboarding.sql#L652`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/drafts/0153_club_onboarding.sql#L652) |
| reopenCourt: re-reads my_clubs before 'already reopened' | [`mobile/lib/desk/source.ts#L107`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/source.ts#L107) |
| revocation journey (11 checks) | [`mobile/e2e/club090/revocation.mjs#L1`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/mobile/e2e/club090/revocation.mjs#L1) |

## 6. Court closure and reopening

| What | Source (immutable) |
|---|---|
| Closure screen: confirmation before reopening | [`mobile/app/desk/closure.tsx#L52`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/app/desk/closure.tsx#L52) |
| closeCourt: staff_block | [`mobile/lib/desk/source.ts#L297`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/source.ts#L297) |
| close_court: 1 (reception) | [`mobile/lib/desk/access.ts#L13`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/access.ts#L13) |
| server: staff_block | [`supabase/migrations/0076_staff_block.sql#L39`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/migrations/0076_staff_block.sql#L39) |
| reopen adversarial journey (36 checks) | [`mobile/e2e/club090/reopen-adversarial.mjs#L1`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/mobile/e2e/club090/reopen-adversarial.mjs#L1) |

## 7. Lost-response protection (staging fixture only)

| What | Source (immutable) |
|---|---|
| availability: staging app only (native id) | [`mobile/lib/testFaults.ts#L37`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/testFaults.ts#L37) |
| setFault(): refuses when unavailable | [`mobile/lib/testFaults.ts#L70`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/testFaults.ts#L70) |
| installedVariant from the bundle id | [`mobile/lib/appIdentity.ts#L5`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/appIdentity.ts#L5) |
| isTestBuild() | [`mobile/lib/testBuild.ts#L10`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/testBuild.ts#L10) |
| four-file checker (Main) | [`docs/release/ws7/verify-lost-response-files.sh#L11`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/docs/release/ws7/verify-lost-response-files.sh#L11) |
| context checker: importers, gates (Main) | [`docs/release/ws7/verify-lost-response-context.sh#L14`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/docs/release/ws7/verify-lost-response-context.sh#L14) |

## 8. Feature switches

| What | Source (immutable) |
|---|---|
| photoUploadsOn() | [`mobile/lib/photoSwitch.ts#L12`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/photoSwitch.ts#L12) |
| upload handler returns while off | [`mobile/components/ProfilePhoto.tsx#L142`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/components/ProfilePhoto.tsx#L142) |
| build guard: approvedFeatures / forbiddenBuildEnv | [`mobile/config/buildGuard.js#L11`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/config/buildGuard.js#L11) |
| server: uploads paused (0117) | [`supabase/migrations/0117_photo_screening.sql#L1`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/migrations/0117_photo_screening.sql#L1) |

## 9. Native configuration

| What | Source (immutable) |
|---|---|
| app.json plugins (LTR, MapLibre, notifications icon) | [`mobile/app.json#L240`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/app.json#L240) |
| eas.json profiles | [`mobile/eas.json#L32`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/eas.json#L32) |
| bundle ids / database refs | [`mobile/lib/variant.ts#L24`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/variant.ts#L24) |
| withLtrLayout plugin | [`mobile/plugins/withLtrLayout.js#L1`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/plugins/withLtrLayout.js#L1) |

## 10. Migration verification (release checker)

| What | Source (immutable) |
|---|---|
| expected-delta.sh: exact backend states | [`scripts/release/expected-delta.sh#L90`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/scripts/release/expected-delta.sh#L90) |
| release-verify.sh: exact identities, bound contract | [`scripts/release/release-verify.sh#L8`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/scripts/release/release-verify.sh#L8) |
| the shared contract | [`docs/release/090/release-contract-090.json#L3`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/docs/release/090/release-contract-090.json#L3) |
| schema-fingerprint.sh: trusted inputs from P12 | [`scripts/release/schema-fingerprint.sh#L12`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/scripts/release/schema-fingerprint.sh#L12) |
| Main: promote_090.sh verify (0001–0135 digest) | [`supabase/tools/promotion/promote_090.sh#L58`](https://github.com/paulsaad/courtbook/blob/3e72d1157072b0fd251ca07d3471e0d843b398cc/supabase/tools/promotion/promote_090.sh#L58) |

## 11. Post-freeze tooling

| What | Source (immutable) |
|---|---|
| post-freeze-check.sh: promoted-freeze mode | [`scripts/release/post-freeze-check.sh#L21`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/scripts/release/post-freeze-check.sh#L21) |
| post-freeze-check.sh: recompute the promotion | [`scripts/release/post-freeze-check.sh#L5`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/scripts/release/post-freeze-check.sh#L5) |
| number-stage.mjs: refuses unreviewed files | [`mobile/scripts/release/number-stage.mjs#L25`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/scripts/release/number-stage.mjs#L25) |

## 12. Release exclusions

| What | Source (immutable) |
|---|---|
| check-release-excludes.sh: real release export + controls | [`mobile/scripts/check-release-excludes.sh#L15`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/scripts/check-release-excludes.sh#L15) |
| sample club kept out of release bundles | [`mobile/lib/desk/sampleBundle.ts#L1`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/desk/sampleBundle.ts#L1) |

## Negative controls

| What | Source (immutable) |
|---|---|
| release-gate-controls.sh: 37 planted defects | [`scripts/release/release-gate-controls.sh#L50`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/scripts/release/release-gate-controls.sh#L50) |
| lost-response-run.sh: 6 breakage controls | [`mobile/e2e/journeys/lost-response-run.sh#L7`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/mobile/e2e/journeys/lost-response-run.sh#L7) |
| cross-platform journey (app desk + website code) | [`mobile/e2e/club090/cross-platform.mjs#L81`](https://github.com/paulsaad/courtbook/blob/56b8ca01c01d5e1c0102ef5df62ebff76e884ef6/mobile/e2e/club090/cross-platform.mjs#L81) |

## Test teardown (Jest open handles, 15 Dec)

| What | Source (immutable) |
|---|---|
| query caches cleared after each test, after unmount | [`mobile/jest.setup-after.ts`](https://github.com/paulsaad/courtbook/blob/cf78c320069a03e5620550e2d79cf00ee56706d1/mobile/jest.setup-after.ts) |
| stores disposed after each test | [`mobile/__tests__/recoveryFailClosed.test.ts`](https://github.com/paulsaad/courtbook/blob/cf78c320069a03e5620550e2d79cf00ee56706d1/mobile/__tests__/recoveryFailClosed.test.ts) |
| the store's 30 s re-check (app behaviour, unchanged) | [`mobile/lib/pendingReservation.ts#L569`](https://github.com/paulsaad/courtbook/blob/9a55ea8648980fd9d4e5dda74cd7e9624477aa07/mobile/lib/pendingReservation.ts#L569) |

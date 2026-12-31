# Native maintainability review and regression-test quality (L46–L47; 7 Dec 2026, Aux)

## L46. Findings (read on candidate 4; no broad refactor before release)

| Finding | Where | Risk | Proposal | When |
|---|---|---|---|---|
| Query keys written inline beside their constants (`["my-agenda"]` in 6 places while `agendaKey` exists; `"day-slots"` in 5) | club, booking, pay, PendingReservation | a renamed key would silently stop refreshing one screen | replace with the exported constants; a lint rule against inline literals for known keys | after 0.8.0 (mechanical, one PR) |
| Largest modules: `lib/activity.ts` 565 lines, `app/club/[id].tsx` 534, `lib/pendingReservation.ts` 478, `app/chat/[id].tsx` 448 | — | review effort; well covered by tests | split the club page panel into its own component (it has its own state) | after launch |
| Duplicated sport definitions | `KNOWN_SPORTS` (fallback) and `SportMark.SPORTS` (drawings) | none: both are intentional, and names come from the catalogue | keep | — |
| Formatting utilities | `money()` (`lib/queries`) and `formatMoney` (`shared/checkoutTerms`) | two money formats (website-shared vs app) | keep `shared/` as the source when localization starts (H34) | with localization |
| Unused asset | `assets/fonts/Archivo_800ExtraBold.ttf` (plus its licence file) is referenced nowhere; Metro does not bundle it | none at runtime | delete in a cleanup PR | after 0.8.0 |
| Test-only routes | `design-preview`, `e2e-games` | none: they redirect in store builds (tested) | keep (screenshot and design tooling) | — |
| Two notice-destination rules | the Bell (`noticeTarget`) and push (`pushTarget`) differ for booking notices that carry both ids (B10) | inconsistent navigation | one function, after Paul's decision | 0.8.x |
| Unnecessary dependencies | none found: no dev client or Flipper; `expo-location` is used (distance ordering) | — | — | — |

## L47. Do the tests catch what they claim? (planted faults)

`mobile/scripts/fault-proofs.sh` plants one fault at a time and requires the guarding tests to **fail**, then restores the file. A fault that leaves the tests green is reported as UNDETECTED. The script refuses to run with uncommitted changes.

| Invariant | Planted fault | Guarding tests |
|---|---|---|
| One payment attempt per tap (no double charge) | a new request key on every tap | payments harness |
| Account isolation | the cache is not cleared on an owner change | `accountIsolation` |
| Read only what was seen | `SEEN_MS = 0` | `seenTracker` |
| Deep-link authorization | push payload for another account accepted | `notificationDestinations`, `pushPayload` |
| Duplicate messages | a retry's duplicate key is no longer treated as sent | `chat` |
| No endless loading | the offline state removed from Notifications | `routeAudit` |
| Club slots contract | another club's row is accepted | `clubSlotsContract` |
| Batch prices never mismatched | a length or order mismatch is accepted | `prices` |

**Also proven elsewhere:**
- **double booking:** the database exclusion constraint, `races/booking_races` (CI), and the booking-lifecycle journey "competing reservations";
- **environment isolation:** 7 identity plants plus 8 separation and dev-tool plants;
- **release-bundle exclusion:** a positive control (the e2e bundle must contain the diagnostics);
- **photo isolation:** the `photoAccountBinding` controls (#304).

**Not verifiable automatically:**
- real OS notification delivery and app-icon badges;
- keyboard geometry on Android edge-to-edge;
- VoiceOver and TalkBack order;
- iPhone 11 picker latency;
- Apple token revocation.

All of these are in `DEVICE-ACCEPTANCE.md`.

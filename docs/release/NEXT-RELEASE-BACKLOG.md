# Next-release backlog (after 0.9.0) — recorded 16 Dec 2026

Items found during the 0.9.0 campaigns and kept **out of 0.9.0** by decision. Each item gives what is wrong, the
evidence, the proposed correction, and whether it needs a schema change (a new freeze, a stage attestation and app
compatibility checks) or only a website or app change.

## A. Platform-admin audit gaps (security / privacy audit)
D-A1 (the platform admin reads, never changes club data) and OD-3 (no admin access to cash drawers) are **preserved**
in 0.9.0; these items make the admin's allowed reads and writes fully recorded.

| # | Severity | Gap | Evidence | Correction | Kind |
|---|---|---|---|---|---|
| A-1 | medium | Admin reads of `booking_notes_list` (private booking notes) and `club_overview` (customer names) are allowed but **not recorded** in `admin_support_access` | `adversarial_rpc_ws3` (#504); `admin_read_audit.sh` 9/9 | migration 0150 (#505 `d5b662ce`): one `m1_admin_support(…)` line in each, STABLE→VOLATILE, access-log action list extended | schema |
| A-2 | medium | Admin **direct table writes** to `clubs.active` and `clubs.payment_mode` skip the reason and the log; the website's ClubReadiness / ClubSettings write the table directly | `adversarial_tables_ws3` "FINDING A-2" | website: route through the logging functions (`admin_set_club_published` and a payment-mode equivalent); then revoke the direct column update | website + schema |
| A-3 | low | Admin `payments_list` read not recorded | `adversarial_rpc_ws3` | add one `m1_admin_support` line to 0150 | schema |
| A-4 | info | The admin can change another person's profile name (0.8.0 moderation) | `adversarial_tables_ws3` | decide whether it stays; if yes, record it | decision |

Constraint for 0150: it makes the admin's call fail inside a READ ONLY transaction. No current caller uses one; the
release guards correctly refuse 0150 for 0.9.0 (it changes the schema fingerprint).

## B. Money
| # | Severity | Defect | Evidence | Correction | Kind |
|---|---|---|---|---|---|
| L-6 | low | Drawer timestamp order: `close_cash_session` sets `closed_at = now()` (its transaction's start), the ledger uses `clock_timestamp()`. A payment that held the drawer while the close waited is **counted** (totals right) but recorded up to one lock wait **after** `closed_at`. No code compares the two today; a timeline or an audit export would show a payment after closing. | R3 chaos round (verifier V4 = 1); deterministic `drawer_close_time_ws5.sh` 3/3 (D2: 1.07 s after) | `closed_at = clock_timestamp()` taken after the FOR UPDATE lock; keep `verify_round.sql` V4 strict afterwards | schema |
| P-1 | info | `club_customers` full list: 277 ms against a 300 ms budget alone, 320 ms under concurrent load | `perf_scale` | a stored normalised phone (schema), when pilot volume needs it | schema |

## C. Daylight saving (Asia/Beirut)
| # | Severity | Defect | Evidence | Correction | Kind |
|---|---|---|---|---|---|
| F-R2-DST-1 (= F-C5-1) | medium, latent | On the autumn change the 23:00 hour happens twice. The website and the desk both place bookings by wall-clock minute: at a club open past midnight with a late price rule, both 23:00 hours can be booked, and one booking hides the other on the calendar. **Not reachable at Cedars/Batroun as configured** (price rules end at 23:00). Next occurrence: 30 Oct 2027 (21:00Z). | Aux round 2 (`localdbDstRepeatedHour`, failing tests waiting for the choice); `tz_ws6` 110/110 | **Paul's decision A or B.** A: close at the first 23:00 (second hour not bookable; simplest). B: both hours bookable; both clients and the usage report place bookings by instant. | server (A) or website + app + report (B) |
| F-R2-DST-2 | low | The usage report puts both repeated hours in one bucket | Aux round 2 | with A/B | report |
| F-C5-2 | low | Some app date labels depend on the device's time zone | Aux round 1 | use the club's time zone (helper exists) | app |

## D. Website, app, map, wording (non-schema)
| # | Severity | Item | Correction |
|---|---|---|---|
| L-2, L-3, L-4 | low | after an expired session the return goes to Overview, not the section; payments page default month uses the UTC date (00:00–02:00 Beirut on the 1st); calendar/settings nav flicker for non-members | #504 `981c2542` (website; tests pass) |
| L-5 | low, latent | on a 390×844 phone the club page's first next free time falls below the first screen **when the club has photos** (photos are off) | decide layout before photos are switched on |
| L-1 | low | re-accepting a used invitation answers `awaiting_confirmation` (no access granted) | wording |
| L-7 | low | while `my_clubs` cannot be read, a receptionist who opens Settings **by address** gets the error page ("Couldn't load this page": `club_readiness` is refused for rank 1), not the role message; nothing is shown. Since #500 `7c1ce0f4` the bar no longer offers the link | settings page: decide the frame from `club_rank`-backed reads, not only `my_clubs` (website) |
| W7-2 | low | a published club's map point can be cleared | refuse while published (schema), or keep |
| W7-3 | info | the coordinate guard is a coarse box around Lebanon | product decision |
| F-R2-MAP-2 | low | Android: map loading > 20 s in the background shows "couldn't load" on return | pause the timer while backgrounded (app) |
| F-R2-OTA-1 | low | the OTA workflow form defaults to `publish` / `live` | safer defaults (tooling) |
| Q1–Q4 | decision | parity: whole-club closure, cancelled list, guest-detail removal (website only); late arrival / reschedule proposals (app only) | Paul: keep or schedule |

## E. Test reliability
| # | Item | Correction |
|---|---|---|
| T-2 (Aux) | 10 app suites pass only in file order (shared mocks) | isolate state per test |
| T-4 (Main) | a crashed browser control is now reported INCONCLUSIVE; the midnight CI crash cause is still unknown | watch; keep the last-20-lines output |
| T-7 (Main) | WS11 redesign: `deployed_club_nav` (read-only, deployed) with the WS8 accounts | build once the accounts exist |
| T-8 (Main) | Seven club090 suites still build through `supabase/drafts` (`cancel_cause`, `draft_definitions`, `gate_audit`, `harness_gates_ws2`, `migration_interrupt`, `onboarding`, `portal` setup path): on the promoted tree (0136–0149 numbered) the draft re-apply fails. Identical on #508 `e4af0b01` and #511; their coverage of the numbered stage comes from `access_matrix`, `app_functions` and the core suites | port each to the numbered build (skip drafts already numbered) or retire it with a pointer to the suite that covers it |
| T-9 (Main) | `perf_scale` 300 ms budget missed (323–330 ms) only while the core suite and vitest ran on the same two cores | re-measure alone before release; see P-1 |

## F. Club-first onboarding follow-ups (16 Dec brief; not in 0.9.0 unless Paul says)
| # | Item | Class |
|---|---|---|
| O-1 | Report a club listing (`club` report target + button on the club page) | schema + website + app |
| O-2 | Record a staff or owner deletion request as "needs attention" instead of only refusing it (Aux's draft 0152 proposes a handover path; review together) | schema + website + app |
| O-3 | Cross-device stale-edit check on `club_application_save` (last write wins per step today; submit is revision-checked) | schema |
| O-4 | Owner editors for courts and prices on the phone (server exists) | app (OTA) |
| O-5 | Acquisition A1–A5: club link previews, share card, QR, tracking, app links (`docs/club/090/CLUB-ACQUISITION-AUDIT.md`) | website; A5 native |

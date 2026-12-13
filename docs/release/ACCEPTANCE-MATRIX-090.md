# 0.9.0 physical acceptance matrix: draft for Aux to complete (13 Dec, Main)

**Not repeated:** anything already passed whose code and behaviour have not changed since.
**Passed and kept:** D2 (overnight background resume, date rollover) on Android and iPhone (13 Dec).
**Remaining date-rollover:** D1, D3, D4.

Legend:
- **Phone**: needs Paul's Android and/or iPhone;
- **Local**: done without Paul (automated or in a browser);
- **Done**: evidence exists.

| Area | Case | Where | Status | Evidence / note |
|---|---|---|---|---|
| Booking safety | two phones, same slot at once | Phone (2 devices) | pending (0.9.0 build) | DB proven: contention 91/91, exclusion constraint |
| Simultaneous bookings | desk walk-in vs player | Phone + web desk | pending | DB: matrix_races, stress |
| Duplicate submission | double tap Reserve / Pay | Phone | pending | request ids proven in DB and API |
| Lost responses | reply lost after commit (fixture-only switch) | Phone | **blocked**: switch not built; Aux proposal to approve | Main checks the database after each session |
| Price changes | price changed between quote and reserve | Local (+1 phone check) | Local done (0130 suites, Saturday journey) | phone: see the "price changed" screen once |
| Cancellation | free / late / club-cancelled | Phone | pending | DB cancel suites |
| Account switching | sign out, sign in another; no data carry-over | Phone | done in 0.8.0; recheck once on 0.9.0 | |
| Session retention | app killed overnight | Phone | **D2 done** | — |
| Date rollover | D1, D3, D4 | Phone | **pending** | Aux's 0.8.0 OTA #448 procedure |
| Club permissions | owner / manager / receptionist each on the desk | Phone + web | pending | access matrix 826/0 |
| Staff suspension | receptionist suspended mid-shift: next action refused, same session | Phone + web | pending | revocation_api S (API proven) |
| Account closure | closing manager refused | Local | done (API) | C section; staff cannot request closure in the product |
| Financial correctness | drawer open → payments → close; difference shown; owner report | Phone + web | pending | conservation, money races, reconcile |
| Customer privacy | admin support view masked; member sees full | Web (Main) | Local done | revocation_api A/B/M |
| Coach journeys | `COACH-AUDIT-090.md` §4 scenario | Web + phone | pending | W-1 fix needed on the website first |
| Profile pictures | only if activated (staging) | Phone | not in scope unless Paul decides | |
| Push notifications | off | — | **not tested** (deliberately off) | |
| External app icon badges | depend on push | — | not tested | |
| Map | MAP-1–16 (Aux) | Phone | pending | or the no-map branch |
| Accessibility | large text 160%, screen reader on booking flow | Phone | pending | web contrast tests pass |
| Offline behaviour | airplane mode on Courts, booking, desk | Phone | pending | |
| Network recovery | flapping network during payment record | Phone | pending | recovery qualification (Aux) |
| Web/mobile sync | booking on phone appears on web desk within a refresh | Phone + web | pending | |
| Visual consistency | after the visual decision | Phone + web | not started | |

**Efficient sessions (proposal; Aux to finalise):**
- **Session 1, 45 min, both phones + laptop:** booking safety, duplicates, cancellation, permissions, suspension,
  sync.
- **Session 2, 45 min:** money day at the desk (drawer, payments, close, owner report), plus offline and network
  recovery.
- **Session 3, 20 min, morning after an overnight:** D1, D3, D4 (+ map if kept).
- **Session 4, 20 min:** coach scenario, accessibility (large text, VoiceOver/TalkBack on the booking flow).

Everything marked Local is done before the sessions, so Paul's time goes only to what needs his phones.

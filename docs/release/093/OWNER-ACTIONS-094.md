# Paul's actions for the Android closed test (and later iOS) — one list (Aux with Main, 20 Dec 2026)

This list merges Main's PRE-TEST READINESS §7 and the mobile steps; Main's document stays the detail for the legal
pages, Apple settings and refreshes. Each GO is one short message on #517 or to us. 📱 = an approval tap in the GitHub
app. **Critical path for 26 Dec: sessions A and B by 21–22 Dec** (Google's review is the part nobody controls).

## Session A — decisions (one message, ~10 min, from the phone)
| # | Action | Why | Expected | 26 Dec? |
|---|---|---|---|---|
| A1 | Legal **L-1** ("b": name and email only, or an address), **L-2** (text approved), **L-4** `GO AUTH-LEGAL-WEB` | both builds stop until the pages are final | Main publishes; "legal pages ready" | **yes** |
| A2 | ~~`GO release/closedtest dd721601 → 614a0665`~~ **done 20 Dec** (fast-forward) | the accepted, frozen candidate | `release/closedtest` = `614a0665` | done |
| A2b | **New (20 Dec):** **Paul chose c5 = `bc699b09` (D5 + D9 + D4), 20 Dec.** Then: `GO release/closedtest 614a0665 → bc699b09` — **Main formally ACCEPTED `bc699b09` on 20 Dec 20:03Z** (#517; fingerprints recomputed = c4; CI ✓) — **DONE 21 Dec: GO given, `release/closedtest` = `bc699b09`, CI ✓** | the first binary carries the sign-in fix | — | **yes** |
| A3 | `GO build android closedtest bc699b09` — **only after** legal pages public, **B2 and B3 checked** (crash variable; EAS allowance = READINESS C15) and the free checks-only run passed (C1) | first store binary | — | **yes** |
| A4 | Optional: the standing rollback GO text in OPS §6a (only after the OTA path is merged) | undo a bad update without waiting | — | no |
| A5 | `GO int refresh-balance` after the build, and the refresh plan (Main §4) | test data beyond 2 Jan | — | yes (after build) |

## Session B — at the laptop (~30 min)
| # | Action | Where | Expected | 26 Dec? |
|---|---|---|---|---|
| B1 | Vercel: turn the Build Command **Override** off on `matchslot-legal` (or tell Main "switch it") | Vercel → matchslot-legal → Settings → Build and Deployment | the legal site builds from `legal-web` | **yes** |
| B2 | Check **`LIVE_CRASH_REPORTING`** | GitHub → repository → Settings → Secrets and variables → Actions → **Variables** | absent, or anything other than `on` (production crash reporting off). Tell us what you see | **yes** (read only) |
| B3 | Check the **EAS build allowance** (READINESS §12.3 C15; restored to the checklist 21 Dec) | expo.dev → your account → Billing → Usage | at least **4 builds** left (closed test Android + iOS, then new staging Android + iOS; STAGING-097 §2), ideally 1–2 spare. Reply "EAS checked: N builds left" | **yes** (read only; before A3) |
| B4 | Play Console: everything marked READY/OWNER in PLAY-CONSOLE-094 §1–§3 and §5 (store settings, App content except privacy URL, listing text and graphics, closed track, India + Lebanon, feedback email, pre-launch report without sign-in) | Play Console → MatchSlot | items turn green; nothing submitted | **yes** |
| B5 | Confirm the Dashboard shows "12 testers for 14 days" for MatchSlot | Play Console → Dashboard | the card is there (account-specific) | yes |

## Approvals as the work happens (📱, ~1 min each)
| # | Approval | When |
|---|---|---|
| C1 | 📱 `eas` for the checks-only run (free: no build is made) | after A1 and "legal pages ready" (before A3) |
| C2 | 📱 `staging-db` for the fresh `stage_attest` | right before the build |
| C3 | 📱 `eas` for the Android build | within 24 h of C2 |
| C4 | 📱 `staging-db` for the first `ct_094_refresh` | after the build (≈ 25–26 Dec) |
| C5 | 📱 `staging-db` for the second refresh | ≈ 2 Jan |

## Session C — the first install (~45 min)
| # | Action | Expected | 26 Dec? |
|---|---|---|---|
| D1 | Play Console: privacy URL and Data safety (after "legal pages ready"; Aux has compared them) | App content complete | **yes** |
| D2 | Internal testing: owner list, upload the `.aab` Aux verified (sha256 on #517), accept Play App Signing, roll out (PLAY-CONSOLE §4) | install link | **yes** |
| D3 | Galaxy A17: install from Play, rows A1–A12, A15, A16 (≈30 min; stop conditions at the top of the list) | all pass | **yes** |
| D4 | Screenshots (STORE-093 §6a) with the demo reviewer account | 2–8 phone images | **yes** |
| D5 | Promote the same release to Closed testing; testers list from 99tests; **Send for review** | "In review" | **yes** |

## Session D — testers (~15 min, when Google approves)
| # | Action | Expected |
|---|---|---|
| E1 | Copy the opt-in link into ONBOARDING Part B with the 99tests bug-form link | handout complete |
| E2 | Send the coordinator message (ONBOARDING A0) with the handout; 99tests assigns T-codes and groups | testers opt in |
| E3 | Weekly: Play → Testers screenshot (opt-in count) | evidence for production access |

## Later, not needed for 26 Dec
| # | Action | Why |
|---|---|---|
| F1 | Merge the closed-test OTA path (`aux/094-closedtest-ota`) after Main's review: `GO release/closedtest + closedtest OTA` | fixes during the test without a new build |
| F2 | iOS: checks-only, build GO, TestFlight internal (IOS-094 §3); App Store Connect export/internal group | internal iPhone testing |
| F3 | Apple revocation settings on staging (Main PRE-TEST §2), only before **external** TestFlight | deletion revokes Apple sign-in |
| F4 | Decide the coaching booking model (LAUNCH-094 §2) and the public-launch backlog order (LAUNCH §1) | public launch |
| F5 | After day 14 with ≥ 12 testers: apply for production access with the collected evidence (LAUNCH §3) | Google decides |

Everything an action needs (text, values, files) is prepared; no step asks Paul to read code. If a step shows something
other than "Expected", stop and tell us; nothing continues on a guess.

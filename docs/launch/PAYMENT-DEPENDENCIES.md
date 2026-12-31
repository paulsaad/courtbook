# Payment dependency register (7 Dec)

**Product direction.** The first pilot is **free**: courts are paid at the club's desk, and MatchSlot charges no fee. MatchSlot's online booking fee starts only once Whish works. Nothing below blocks the free pilot.

| # | Dependency | Owner | Status | Blocks | Evidence already in place |
|---|---|---|---|---|---|
| P1 | Operator entity (merchant of record) | Paul, with a lawyer | open | Whish onboarding; legal pages | — |
| P2 | Model 2 confirmed (fee only, no club money online) | Paul | recommended; not formally confirmed | P1, P3 | 0105 design; payments research (3 Dec) |
| P3 | Whish merchant account | Paul → Whish | not started | everything online | questionnaire ready (`WHISH-QUESTIONNAIRE.md`) |
| P4 | Whish written API answers (questions 8–15) | Whish | not started | the adapter | provider interface; contract tests with a fake gateway (`supabase/tests/api/gateway*.mjs`) |
| P5 | Sandbox credentials | Whish | not started | adapter tests; staging run | simulator (#338): 24 scenarios, provider-independent |
| P6 | Fee amount (about $1) and whether there is a fixed charge (question 4) | Paul, from Whish's answer | open | pricing; legal pages | fee in whole cents (0107) |
| P7 | Refund path: API or manual (question 15) | Whish → Main | open | refund execution | manual recording, audited (S12–S20); finance check FC04/FC05 |
| P8 | Settlement statement or export (question 7) | Whish | open | reconciling settlements | finance check FC01–FC09 (#338) |
| P9 | Lawyer: fee refund policy, consumer law, BDL (if anything other than Model 2) | Paul | open | terms; refund rules | D1 fee rule implemented (0105) |
| P10 | Staging configuration: provider keys as secrets, callback URL | Paul (approval) → Main | not started | staging run | health checks (#341) |
| P11 | Staging sandbox run: failure, pending, unknown, late, duplicate | Main, then Paul approves | after P5 | live | simulator scenarios to repeat |
| P12 | Monitoring: refund backlog and unresolved attempts over 48 h, alerting | Main | design done | live | `payment_refund_backlog`, `payment_reconciliation_health`, health checks |

**Critical path to the online fee:** P1 → P3 → P4 and P5 → adapter (Main, a few days) → P10 → P11 → live with one club.

**The slowest link** is the entity plus the merchant account (weeks). The engineering is days, and can start the moment P4 and P5 arrive.

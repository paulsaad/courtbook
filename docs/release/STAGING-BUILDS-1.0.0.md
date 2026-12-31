# The two staging builds of 1.0.0: every run with its exact inputs (Main, 30 Dec; prepared, nothing integrated or built)

Starts only when Paul has confirmed the 12-sport update on both phones: a build of 1.0.0 doesn't take updates of 0.9.0, and once int is at 1.0.0,
builds 7 and 8 get no more. The app's code is the same as in that update; new are the version and the build itself.

| # | GO | Run | Inputs | Goes on only if |
|---|---|---|---|---|
| 1 | `GO int 1.0.0 <commit>` (covers 1 to 3) | Main moves int forward | the frozen commit, all CI green on it | fast-forward |
| 2 | same | "Staging database" `stage_attest`, read only; Paul approves **staging-db** | `confirm_ref=pwznauyioqykdwodwpvx`, branch int | staging=0178, 170 applied, sha256 `5b40a6fe…cefec84` |
| 3 | same | Main records it on int: one file, `deployed-stages.txt` | run id of 2 | nothing else differs |
| 4 | `GO free checks 1.0.0` | "Mobile build (EAS)", twice | branch int, app `staging`, platform `android` then `ios`, checks_only **on**; Paul approves **eas** | both green; nothing is built |
| 5 | `GO paid staging builds 1.0.0` | the same twice, checks_only **off** | Paul approves **eas** | two paid builds |
| 6 | | Paul installs over builds 7 and 8, tests | Aux's checklist | everything passes: 1.0.0 is accepted on staging |

**Why 2 again:** the build accepts the database check only from the very commit it builds (the record apart). The check made for the 12 sports ran
on an older commit. It is good for 24 hours, and no other staging-database run may be started before the builds.
**App defaults to `live`** in that form: it must read `staging`.
**Not needed:** a database backup (nothing is applied), a new staging website (it differs only in the legal texts, which come with the launch).

**Stop:** a red check; another sha256 in 2; a paid build that fails: no second paid try before the cause is found.
**Back:** nothing to undo on phones, builds 7 and 8 stay installable. int back to 0.9.0 would be a new commit with its own GO.
**Untouched:** c6.1 and its track, production, `main`, the stores. The four new sports stay off.

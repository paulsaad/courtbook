# Physical-device acceptance: the complete matrix (Aux, 12 Dec)

One index of every row Paul runs on the Galaxy A17 and the iPhone 11, in order. Each row is defined in the document named.
**Blocking** rows must pass before the next stage. "Record" rows note behaviour for a decision.

| Sitting | When | Rows | Defined in | Blocking |
|---|---|---|---|---|
| **1. 0.8.0 corrective update** | after the #448 update is authorized and published | U1–U3 (update present, Device Fee Club wording, push and payments still off); **D1–D4** (date rollover: midnight open, overnight background, future day kept, Post a game) | `OTA-080-CORRECTION-PROCEDURE.md` §4 | all |
| **1b. 0.8.0 open rows** | any time on 0.8.0 | 1.5 price change (needs a staff sign-in route: Main's #450, or defer to 0.9.0); 8.1–8.2 lost answer (forced); 11.1 screen readers | `DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md` | 1.5 and 8.x: Paul decides; 11.1 yes |
| **2. 0.9.0 install** | after the 0.9.0 staging builds (`BUILD-PROCEDURE-090.md`) | About: 0.9.0 / runtime 0.9.0 / staging / built-in; the 0.8.0 data and sign-in survive the upgrade | `BUILD-PROCEDURE-090.md` §5 | yes |
| **3. Player regressions** | first 0.9.0 sitting | Group **P** (0.8.0 flows on 0.9.0), **C**/**D** date rows again on 0.9.0, the Cancel button gone after the start | `DEVICE-ACCEPTANCE-090.md` §3 Group P | yes |
| **4. Club workspace** | fixtures `dfx-090-club.1` loaded (Main) | Group **F** (money, drawer, voids, refunds, reports, money window), **S** (roles, privacy, isolation), **B** (calendar, walk-ins, arrivals, hours, closures) | `DEVICE-ACCEPTANCE-090.md` §3 | F and S required before the commercial pilot |
| **5. Map** | same builds | **MAP-1–16** (MAP-6 retired; MAP-9 Lebanon detail and MAP-15 record) | `DEVICE-ACCEPTANCE-090.md` Group M | yes, or take the map out (map-off update or the no-map build) |
| **6. Keyboard, offline** | same | Group **K** (keyboard and text), **O** (offline recovery) | `DEVICE-ACCEPTANCE-090.md` | yes |
| **7. Accessibility** | same | **AX-1–13** (VoiceOver and TalkBack), **TX-1–2** (largest text), **SS-1** (iPhone 11), **KB-1** | `ACCESSIBILITY-090.md` §3–4 | yes |
| **8. Push and icon badge** | **only if push is activated** (separate decision and build) | **PQ-1–17** (PQ-14 and PQ-15 are record rows) | `PUSH-QUALIFICATION-090.md` §4 | yes, for push |

**Count:**
- 0.9.0 sittings 3–7: about 140 rows;
- push: 17 rows;
- 0.8.0: 7 rows plus the open ones.

**Evidence:**
- screenshots named `<row>-<A17|iP>`, one folder per sitting;
- Main's read-only database checks where a row has a database column.

**Never during a sitting:** a merge, a migration, a fixture change or an update, unless that sitting's own authorization
names it.

# Closed-test feedback: collect, classify, act (Main, 19 Dec)

**Aim:** one place for every tester finding, a severity that decides the speed of the fix, and a weekly summary for Paul.

## 1. Where feedback comes from
| Source | How it arrives | Who moves it |
|---|---|---|
| **99tests** bug reports (steps, device, screenshots) | The 99tests platform | **Paul** gives Main the reports (export, forwarded email, or pasted text), daily during the test |
| **In the app:** Profile → Help & Feedback ("App problem" or "Suggestion") | Stored on staging with the device and app version. Shown on the admin page **Reports → App problems and suggestions** | **Paul** (admin) checks the page. Main reads it with Paul's approval |
| Testers who report a player or a message | Reports page, "Player reports" | Paul, as moderator (the existing process) |
| Crashes | Sentry (staging project), with no names | Main checks daily |

## 2. One list: GitHub issues, triaged by Main
Each finding becomes one issue in `paulsaad/courtbook`, with the labels created on 19 Dec:
- `ct:feedback` + `ct:needs-triage` when it arrives;
- one severity label:
  - **`S1-blocker`:** a wrong booking or money record, data shown to the wrong person, sign-in impossible, or a crash in a core flow;
  - **`S2-major`:** a core flow works only with a workaround, or many testers hit it;
  - **`S3-minor`:** confusing or inconsistent;
  - **`S4-cosmetic`:** wording or polish;
- one area label: `area:booking`, `area:games`, `area:coaches`, `area:account`, `area:club` or `area:other`;
- at the end: `ct:fixed` (with the update or release named) or `ct:not-a-bug` (with the reason: works as designed, test data, or device).

**Issue text:**
- What the tester did, what they expected and what happened;
- device and Android version;
- app version (Profile → About);
- the 99tests id, if any;
- Main's reproduction on staging, or "not reproduced".

**Privacy:**
- No tester names, emails or phone numbers in issues. The 99tests id is enough.
- Screenshots are cropped to the app.

## 3. How fast
| Severity | Action |
|---|---|
| S1 | Main reproduces it the same day and stops what it is doing. The fix goes out as an app update (Aux) or a website release (Main), each on Paul's GO. If data was affected, Paul is told at once |
| S2 | Fixed in the next weekly update, on Paul's GO |
| S3, S4 | Collected. Decided with Paul after the closed test, unless trivial and safe to bundle |
| Feature requests | Recorded as `S4-cosmetic` + `enhancement`. **No new features during the test** |

## 4. Weekly summary for Paul (Main, each Monday)
- Counts: new, fixed, open, by severity and area.
- The S1 and S2 items, one line each with their status.
- Patterns: what confuses testers most.
- What is proposed for next week's update.

## 5. Test data
The test clubs are `ct-094`. The weekly refresh (Paul approves the staging-db gate) keeps them looking used.
- **"Slot taken" reports:** a slot taken by a "Walk-in … (test)" customer is expected.
- **"I can't message the coach":** expected while decision C1 is open (no WhatsApp number on the test coaches).

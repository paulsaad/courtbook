# Chat notices without text: migration 0102 (H4)

**Decision (Paul, 26 Nov):** chat-message text never goes into notifications or notification emails. This must be in place before players are invited.

Ported from PR #87 (reviewed, never applied) onto the 0.5.0 line.

## What changes

| Part | Before (0074 / 0026) | After 0102 |
|---|---|---|
| New chat notice | `<name>: <first 80 characters>` | `New message from <name>` |
| Existing chat notices | Hold the excerpt, including deleted and hidden messages | Rewritten to `New message from <name>`; the excerpts are discarded |
| Email claim (`claim_notifications_to_email`) | Returns the stored text | For chat notices, returns `New message from <name>`, never the stored text |
| Email route (`/api/notify/email`, website) | Sends the stored text | For chat notices, a fixed subject and line plus the game link; the stored body is not read (`src/lib/notifyEmail.ts`) |

**Unchanged:**
- **The rest of the trigger:** who is told, hidden games, blocks, and one unread notice per game.
- **Other notification kinds.**
- **Moderation evidence:** report snapshots, admin-only.
- **Grants.**
- **Push text (0072),** which never carried the text.
- **The apps:** neither the website nor the app parses chat notice text, so no app change is needed.

**Concurrency:** 0102 first locks `match_messages` against writes (SHARE ROW EXCLUSIVE; reading chat goes on) and `notifications` exclusively (ACCESS EXCLUSIVE, because it adds a column).
- **How long the locks are held:** until 0102 commits. For that whole time, reading or writing notifications and posting chat messages wait.
- **What the 10-second `lock_timeout` bounds:** only the wait to acquire the locks, not how long they are held.

**Measured interruption** (`supabase/tests/chat_privacy/volume.sh`; players reading their Activity every 50 ms, posting chat and marking read; Supabase's 8 s statement timeout for signed-in players; local machine, 2 CPUs):

| Notifications (chat) | 0102 to COMMIT | Longest wait: read / post / mark read | Failed player operations |
|---|---|---|---|
| 5,013 (2,008) | 0.10 s | 7 ms / none overlapped / 38 ms | 0 |
| 50,013 (20,008) | 0.44 s | 357 / 164 / 383 ms | 0 |
| 500,013 (200,008) | 5.2 s | 5.1 / 4.9 / 5.1 s | 0 |
| 2,000,013 (1,000,008) | 31.9 s | 8 s (timeout) | 18 (statement timeout) |

At pilot volumes the pause is well under a second, so the design stays. The preflight (F9) STOPs above 100,000 notifications, about 1 s here, leaving room for slower hosted hardware. Above that, a different approach would be needed.
- **In-flight writes:** a chat message already being written finishes first, and 0102 then rewrites its old-trigger notice.
- A message posted meanwhile waits and gets the new trigger.
- If the locks are not obtained within 10 seconds, 0102 fails and changes nothing.

Without the locks, a writer that fired the old trigger after the rewrite but committed before 0102 did would keep its excerpt. The test reproduces this as case K1.

**Provenance, not wording.** 0102 adds `notifications.text_free` (boolean, not null, default false). Only 0102's trigger and its rewrite set it to true, and clients cannot set it: they cannot insert notifications and may update only `read_at` (0069; postcheck P8).
- **The rewrite:** changes every chat notice without the mark. On the first application that is every existing chat notice, whatever its wording.
- **The postcheck (P3):** counts chat notices without the mark.
- **What can't fool it:** a sender can't use a name that looks like a safe notice to keep an old excerpt from being rewritten. For example, "New message from Sam" writes "door code 1234", then renames to "Sam: door code 1234" (case A0–A1).
- **What can't break it:** a rewritten notice stays valid after any rename. For example, "Ali: Coach" renames to "Ali" (case N1b).
- **What text remains:** a rewritten notice's text comes from the sender's current name, never from the message.

**In-transaction guard:** 0102 checks, inside its own transaction, that:
- no other notification changed;
- no existing report changed (a report filed meanwhile is new, not changed);
- the number of chat notices is the same;
- every chat notice now carries the mark.

Otherwise it fails and changes nothing.

## Rollout
| Where | How | Checks |
|---|---|---|
| Staging | `staging-db.yml`, `apply` with `migrations: 0102`, after 0101. One at a time | `chat_0102_preflight` before; `chat_0102_postcheck` after (both also as read-only actions) |
| Live | `live-db.yml`, step `0102`, the last step, after `0101` | `supabase/live/chat_0102_preflight.sql` and `chat_0102_postcheck.sql` (status mode) |

**Preflight.** It pins the exact functions 0102 replaces (0074's trigger, 0026's claim, by md5) and checks:
- the trigger is attached and enabled;
- the claim is callable by the server key only;
- reports are unreadable by client roles.

It also reports how many chat notices hold text.

**Postcheck.** It pins 0102's exact functions and checks:
- no chat notice holds text;
- the trigger is still attached;
- the same grants hold;
- push text is unchanged.

Each needs Paul's approval. Nothing here has been applied anywhere.

## No rollback: recovery instead
An ordinary rollback would restore 0074's trigger, which copies chat text again. That is never a recovery target, and the discarded excerpts cannot come back.

**`supabase/rollback/0102_recovery.sql`** (separate approval; no workflow runs it) puts both functions into a quiet state that is at least as private as 0102:
- **Chat notices:** none are created. Chat itself keeps working.
- **Email:** chat notices are never emailed.
- **Data:** no row and no grant changes.

**Return to normal:** apply 0102's function definitions again (0102 is idempotent), then run the postcheck.

The staging `undo_0099_0101` action refuses while 0102 is applied, and 0102 itself cannot be undone through it.

## Tests (local)
- **`PSQL="sudo -u postgres psql" bash supabase/tests/chat_privacy/notice.sh`:**
  - legacy state built with 0074's trigger (a deleted, a hidden, a grouped and a live message);
  - preflight, then a control (the postcheck STOPS before 0102), then 0102, then the postcheck;
  - nine behaviour checks C1–C9;
  - idempotence, and the preflight refusing a second apply;
  - three guard cases;
  - concurrency K1–K4 with two sessions: K1 is the control and reproduces the leak without the locks; K2 a writer during 0102; K3 an in-flight writer; K4 the 10-second bound;
  - names chosen to look safe, A0–A2, and later renames, N1–N3 including N1b: rewritten regardless of wording; P3 stays OK after a rename; an unmarked row STOPS whatever it says;
  - five recovery checks;
  - eleven mutants, caught with the exact-fingerprint checks ignored (including rewriting only notices whose wording looks unsafe, and a trigger that does not set the mark).
- **`.github/tests/live-db-steps.py`** and **`live-db-rehearsal.sh`:** 0102 is the last live step, rehearsed from 0077 through 0102.
- **`.github/tests/staging-050-steps.sh`:** the staging apply, checks and undo refusals for 0102.
- **`src/app/api/notify/email/route.test.ts`:** chat emails ignore the body in every form, including text dressed as the safe form. #138's security tests are unchanged.

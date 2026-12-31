# Push token possession (P-801): threat model, 0135, contract for Aux (Main, 9 Dec; WS12, WS13)

**Status:**
- Implemented locally as migration `0135_push_token_possession.sql`, with its undo.
- Tested: `supabase/tests/push/push.sh`, 114 checks, with controls.
- Applied nowhere. **Push stays off**: no Expo token, no Vault secret, no worker schedule.

## 1. Threat model

**Assets:**
- The content of notifications. The lock-screen text is generic (four sentences); the data carries ids only.
- Who receives them.
- An account's ability to receive its own notifications.

| Attacker has | Could before 0135 | Can after 0135 |
|---|---|---|
| Another installation's **Expo push token** (logs, a screenshot, support) plus an ordinary account | Pause the owner's pushes until its next app start, repeatedly; route **its own** notices to the owner's phone | Nothing reaches the owner from the attacker; the owner is not paused. The attacker can cause at most 3 silent data-only challenges per token per hour on the owner's phone, and each is ignored |
| A copied **installation id** (it is client-generated, not a secret) | Nothing without that installation's secret (0124 `installation_bound`) | Same |
| Repeated registration attempts | Keep the owner paused | Rate-limited challenges (3 per token, 5 per account, per hour); after that the answer is `proof: limited` and nothing is sent |
| Public client RPCs | `forget_push_device` needs the installation's secret; `register_push_device` needs a signed-in account | Same; `confirm_push_token` needs the signed-in owner of the installation, its secret, and the nonce that only the phone holding the token received |
| An old app version | 0.7.x never registers push | Same. A 0.8.0 build without the challenge handler can never prove a **contested** token: its new account receives no push until the old holder's binding dies (30 days without a heartbeat, or its session ends). It never receives another account's pushes. |
| Stale or delayed receipts | Receipts are keyed by job; `DeviceNotRegistered` disables that installation | Same |

## 2. The mechanism

Two credentials, both issued or checked by the server:
- **Installation secret** (0124). 64 hex characters, issued by the server at bind and returned once. The database keeps
  only `sha256`, and the app keeps it in secure storage. It proves "I am the app that installation X was bound to".
  Rotation:
  - a new bind (another auth session, or `p_rotate`) issues a new secret, and the old one stops working.
  - Revocation: `forget_push_device(installation, secret)` at sign-out, account closure (`push_forget_closing`), or
    the 30-day lease.
  - Recovery: a lost secret means re-binding. On the same account and session this is a heartbeat; otherwise a new bind
    under the current session with `p_rotate`.
- **Token proof** (0135). Possession of a push token is shown by **receiving** a push sent to it:
  1. Account B registers a token that another account's **live** installation holds. Live means enabled, seen in the
     last 30 days, with its auth session present.
     - The owner A is **not** touched.
     - B's installation is bound with `token_proven = false`, and the answer carries `"proof": "pending"`.
  2. A challenge job (outbox kind `v`) is queued. The worker sends a **data-only** push to the token:
     `{v:1, t:'v', i:<B's installation>, n:<64-hex nonce>}`, with TTL 10 minutes, and no title, body, sound or badge.
  3. Only the phone that holds the token receives it. If that phone's app **is** installation `i`, it calls
     `confirm_push_token(i, its installation secret, n)`:
     - the server checks that the caller owns `i`, that the secret matches, and that the nonce is the latest pending
       one and unexpired;
     - it marks the token proven;
     - **only then** it pauses the other account's installation with that token (`token_moved`) and drops its queued
       pushes.
  4. **Attack:** the challenge lands on A's phone. A's app sees `i` is not its own and ignores it. If it answered
     anyway, the server would refuse (`not_pending`: A's installation has no pending challenge). B never sees the nonce.
     The challenge expires, and nothing changes for A.
  5. Until proven, nothing but its own challenge is delivered to B's installation (`claim_push_work`: `unproven`).

**Unchanged:**
- The same account's reinstall: its other installation with the token is replaced at once.
- A **dead** holder (disabled, lease over, session gone) protects nobody: the claim is proven at once and the old one
  paused (R12k).
- Taking over an installation needs its secret.

## 3. Queued notifications and account changes (WS13)

`claim_push_work` re-checks every authorisation at the moment of sending. A job queued for account A is dropped, with
its reason recorded, if at that moment:
- the installation's owner is no longer A (`not_owner`);
- it is disabled;
- its lease or session is gone;
- the account is closing or suspended;
- the notice is read, revised, blocked, hidden or out of the player's preferences;
- the player is no longer in the game;
- the token is unproven.

A job therefore becomes deliverable to account B only if B owns the installation and its proven token at send time.

**Residual race (documented, not removable):**
- A job claimed for A at time t is handed to Expo up to a few seconds later. If A signs out in that window, the push
  may still arrive.
- Exposure is minimised by content: "MatchSlot" plus one of four generic sentences, and ids only in the data.
- Opening the notification re-authorises with the then-current session (app side, Aux).

## 4. Tests (`supabase/tests/push/push.sh`)

| Check | What it shows |
|---|---|
| R12b, R12f | a claim never removes, rebinds or pauses the live owner |
| R12c | the owner keeps its queued pushes; the claimant is unproven, answer `proof: pending` |
| R12d, R12d2 | the owner's notices still reach the owner; nothing of the claimant's is sent except its challenge, which is data-only, 600 s, carries its installation id and a 64-hex nonce |
| R12e | the owner's heartbeat changes nothing |
| R14a | no proof without the nonce (a guess is counted) |
| R14b | the victim's app cannot be tricked into proving the claim |
| R14c | another account, or a wrong secret, cannot use the claimant's installation |
| R14d | visitors cannot call `confirm_push_token` |
| R14e | an expired challenge proves nothing |
| R14f | at most 3 challenges per token per hour, then `proof: limited` |
| R12g | the owner's own token rotation still works |
| R12h, R12i | the legitimate case (a phone reinstalled with another account): proven on its own phone, the old account's installation paused only then, and the new account's notices arrive |
| R12j | a proof is single-use |
| R12k | a dead holder is replaced at once |

Controls (`push_controls.sh`, every planted fault caught):
- `CONTROL=noproof` (the 0131 rule) fails R12c–R12e;
- `takeover`, `noclear`, `noguard` and `tokendelete` as before.

Website: `src/lib/push/expo.ts` sends `t: 'v'` as data-only and refuses text on it (`expo.test.ts`).

Migration sequence:
- 0135 survives an interruption at its end and mid-run, and its undo restores the schema exactly (`sequence.sh`).
- The staging step has its own phrase, `apply 0135 push token possession on staging`, with a read-only preflight and
  postcheck (`staging-080b-steps.sh` B7).

## 5. Contract for Aux (the app)

1. `register_push_device` may answer an extra key, `"proof": "pending"` or `"proof": "limited"`. Both mean the token
   is not yet usable for this installation. Show nothing to the player and keep the stored secret. After `limited`, do
   not re-register more often than the normal heartbeat.
2. On a data-only push with `data.t === 'v'`:
   - if `data.i` equals this app's installation id and the stored secret exists, call
     `confirm_push_token(data.i, secret, data.n)` (signed in) and ignore the answer apart from logging its code;
   - otherwise ignore it.
   - Never navigate, show, or store anything from it.
3. Answers:
   - `proven`;
   - `not_pending` (already proven, or nothing to prove);
   - `expired`: the next heartbeat asks again;
   - `mismatch`: wrong installation, secret or nonce. Do not retry.
4. The challenge must be handled in the background and in a cold start (iOS: `content-available`; Android: data
   message). If it cannot be, the claim expires and the next app start claims again.

## 6. Not done

- The worker schedule and Expo credentials: withheld, as is push activation.
- The app handler: Aux.
- Pruning of old challenge rows: they are small and cascade with the installation; a 7-day prune can join
  `push_maintenance` later.

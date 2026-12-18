# Push sender: security boundary, device ownership, activation (0124)

Status: **implemented in draft PR (0124); nothing activated.** Push stays off until a separately authorized activation.

## 1. What the sender can do (Paul, 7 Dec, 4.8)

The sender route (`/api/internal/push/send`) talks to the database as the role **`push_sender`**, never as the service
role.

| Right | push_sender | Evidence |
|---|---|---|
| Execute functions | exactly seven: `push_prepare`, `claim_push_work`, `record_push_results`, `push_receipts_due`, `record_push_receipts`, `push_maintenance`, `push_health` | `push.sh` S1 enumerates **every** function in `public`; postcheck Q4 on the environment |
| Tables and views | none (no select, insert, update or delete on any) | `push.sh` S2; postcheck Q4 |
| Booking, cancellation, payment confirmation, refund, credit | refused (`permission denied`) | `push.sh` S3; `push_api.mjs` API12 through PostgREST |
| What the seven functions write | `push_*` tables and `notice_read_audit` (pruning) only | `push.sh` S4 (static: no write to booking or money tables) |

The seven functions are `security definer` (owner `postgres`). The boundary is therefore **the reviewed code of those
seven functions**, not a database permission on the tables they touch. That is the same model as every RPC in this
schema.

**The credential.** PostgREST switches to `push_sender` when the request carries a JWT whose `role` claim is
`push_sender`, signed with the project's JWT secret.
- The migration creates the role and grants it to `authenticator`.
- The JWT is a **configuration step (not authorized tonight)**: Paul creates it once, outside the repository, and stores
  it as the server-only Vercel variable `SUPABASE_PUSH_SENDER_JWT`.
- If it is missing, the route answers `not_configured` and sends nothing. **There is no fallback to the service-role
  key** (route test).
- If the project has moved to Supabase's asymmetric JWT signing keys, a custom-role JWT cannot be minted the same way.
  Then the alternative is a Postgres login role used only by the sender over the pooler. That has the same rights, but
  needs a database password instead of a JWT. Decide at activation, after checking the project's settings.

**Residual risk, stated plainly.**
- Anyone holding `SUPABASE_PUSH_SENDER_JWT` can run the seven functions: send or skip pushes, and read the payloads
  `claim_push_work` returns (ids, revs, the generic text, the badge).
- They cannot touch bookings or money.
- `CRON_SECRET` protects the route; the JWT protects the database.

## 2. Device ownership and the lost-secret cases (4.1–4.3)

| Case | Server behaviour | Client recovery |
|---|---|---|
| Bind succeeded, answer lost | the row exists with a secret the phone never got | next call `register(..., p_rotate => true)`: a new secret, same account |
| Secret returned but not stored | same | same: `p_rotate => true` while the phone has no stored secret |
| App killed right after registering | same | same, at the next launch |
| Next heartbeat returns `device_secret: null` but the phone has no secret | the server cannot know | the phone sends `p_rotate => true` (never relies on a heartbeat to deliver a secret) |
| Same installation, **another account** | **refused `installation_bound`** unless the phone proves the binding: `p_current_secret` matches, or the binding's lease ended (30 days without heartbeat), or its auth session no longer exists (signed out online) | send the stored pending forget first (O2), or pass the secret it holds as `p_current_secret`. If it holds no secret at all, generate a new installation id; the same Expo token on the new installation removes the old row |
| Two sessions of one account register at once | serialized on the row (`FOR UPDATE`); the last bind's secret is the valid one | the session that lost gets `stale` on its forget, which is harmless |
| An outdated account's registration arrives after a newer account bound the phone | **refused `installation_bound`**: it cannot prove the newer binding | none needed; the newer binding stays |
| A delayed forget with an old secret | `stale`, nothing removed | discard it |

The required sequence is tested in `push.sh` R10–R10f:
1. A registers.
2. A signs out offline.
3. B registers: refused until the phone shows A's secret.
4. The phone sends A's stored forget: `forgotten`.
5. B binds.
6. A's delayed duplicate forget arrives: `stale`.
7. B stays bound and receives its own later notice.

**Contract changes for Aux** (additive; announced on #292):
- `register_push_device(..., p_rotate boolean default false, p_current_secret text default null)`.
- The new refusal code is `installation_bound`.
- `push_preferences` and `set_push_preferences` return **one JSON object** (not a list) through PostgREST
  (`push_api.mjs` API8–9).

## 3. Delivery guarantees (unchanged from plan §3.11)

| Layer | Guarantee |
|---|---|
| Logical job | Exactly one row per (device, notice, rev), per (device, conversation, seq) and per (device, generation), by unique indexes. |
| Hand-over to Expo | At least once while unacknowledged. A lost Expo answer or a sender that dies before recording leaves the job claimed for 2 minutes, after which it is claimed and sent again. Expo has no idempotency key, so this can duplicate one push; `collapseId` and `tag` make the phone replace it. Transient errors: at most 5 attempts with backoff of 1, 5, 15 and 60 minutes. Permanent errors: never retried. |
| Delivery to the phone | Best effort (Expo, APNs, FCM). Never "exactly once". |
| Authorisation | Re-checked at claim, immediately before sending: owner, device enabled, 30-day lease, auth session, closing, suspension, 24 h expiry, read state, current rev, category preference, blocks, hidden game, game membership, conversation access. |
| Window that cannot be closed | A change committed **after** `claim_push_work` returned and before Expo delivers (at most the sender's run, about 1 minute, plus provider delay) can still produce one push for something just read, blocked or left. The text is generic (D10) and a tap re-checks the account (O7). |

## 4. Activation (each step separately authorized; none done)

1. Apply 0124 on staging: `authorize = apply 0124 push infrastructure on staging` (preflight, apply, postcheck).
2. Paul:
   - creates the push_sender JWT (or decides on the login-role alternative, §1);
   - creates the Expo access token;
   - stores both as server-only Vercel variables on `courtbook-staging` (`SUPABASE_PUSH_SENDER_JWT`, `EXPO_ACCESS_TOKEN`).
3. Add the one-minute schedule for `/api/internal/push/send` to `vercel.json` (a reviewed commit). Until then nothing
   calls the route.
4. Set `PUSH_ENABLED=1` on staging only, then run the device checklist (plan §10).
5. Android needs Aux's `GOOGLE_SERVICES_JSON` (FCM). iOS needs the APNs key in EAS.

Turning it off: `PUSH_ENABLED=0` (the next run sends nothing; queued jobs expire after 24 h).

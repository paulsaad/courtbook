# Route-by-route access review (campaign WS8)

**Evidence.** `supabase/tests/web_e2e/route_access.mjs` (browser journeys, in CI) visits every page route in Chrome, against the real website and database, as six people:

| Person | Who |
|---|---|
| visitor | not signed in |
| player | owns a booking and a payment |
| another player | — |
| desk | staff of the demo club |
| other desk | staff of another club |
| admin | MatchSlot admin |

Each outcome is compared with the matrix below. Wherever a person must not see a page, the page's text is checked for the owner's name and phone (never found). Then every API route is called **not signed in**, with GET and POST: none answers 200 with data, and the database is unchanged afterwards.

**Result on 7 Dec: 265/265.**

**Control.** In the scratch database, another player is made an admin (a role escalation). The journey then fails on the admin pages, so the matrix sees privilege changes.

## Pages

**Outcomes:**
- **ok**: the page itself;
- **login**: sent to sign in;
- **home**: sent to the home page;
- **gone**: sent to another page (for example `/staff` → `/staff/<their club>`, `/bookings` → `/me`);
- **notfound**: "This page does not exist, or it is not available to your account";
- **denied**: the page's own refusal ("Admins only.", "You are not staff at …", "Your account is not staff at any club").

| Route | Visitor | Player | Another player | Desk | Other desk | Admin |
|---|---|---|---|---|---|---|
| `/`, `/courts`, `/club/<slug>`, `/club/<slug>/info`, `/privacy`, `/terms`, `/support`, `/levels`, `/delete-account` | ok | ok | ok | ok | ok | ok |
| `/club/<slug>/coaches`, `/club/<slug>/matches`, `/coaches`, `/coaches/<id>`, `/play`, `/matches/<id>` | login | ok | ok | ok | ok | ok |
| `/login` | login (the page) | home | home | home | home | home |
| `/bookings` | login | gone | gone | gone | gone | gone |
| `/bookings/<the player's booking>` | login | ok | **notfound** | **notfound** | **notfound** | **notfound** |
| `/pay/<the player's hold>` | login | ok | **notfound** | **notfound** | **notfound** | **notfound** |
| `/me`, `/profile`, `/notifications`, `/messages` | login | ok | ok | ok | ok | ok |
| `/details` | login | home (already done) | home | ok | ok | ok |
| `/staff` | login | denied | denied | gone | gone | gone |
| `/staff/<slug>`, `/staff/<slug>/payments`, `/staff/<slug>/settings` | login | denied | denied | ok | **denied** (another club) | ok |
| `/admin`, `/admin/clubs`, `/admin/clubs/<slug>`, `/admin/payments`, `/admin/reports`, `/admin/deletions`, `/admin/notices`, `/admin/photos`, `/admin/sports` | login | denied | denied | denied | denied | ok |
| `/admin/monitoring` | notfound | notfound | notfound | notfound | notfound | notfound (not configured locally) |

**Not covered:** `/account-closed`, `/age`, `/coach`, `/pay/return`, `/pay/app-return` and `/profile/blocked`. They are step pages reached from a flow, and the flows' own journeys cover them.

## API routes, not signed in (GET and POST)

| Route | Answer |
|---|---|
| `/api/account/close`, `/api/admin/delete-account` | 403 (POST) / 405 (GET) |
| `/api/internal/deletions/retry`, `/api/internal/payments/sweep`, `/api/internal/push/send`, `/api/notify/email`, `/api/account/apple-token`, `/api/account/apple-delete` | 503 `not_configured` (no secret configured locally) / 405 |
| `/api/native/pay/start`, `/api/native/pay/status` | 503 `payments_not_configured` / 405 |
| `/api/pay/start`, `/api/pay/simulate` | 400 `bad_request` / 405 |
| `/api/payments.csv` | 400 (no club or month) |
| `/api/player-photo`, `/api/club-media` | 403 / 400 |
| `/api/player-photo/pending`, `/api/admin/photo-evidence/<id>`, `/api/monitoring/test` | 404 / 405 |

None answers 200, and none returns a name, phone or e-mail address. The counts of bookings, payments, deletions, payment attempts, pending photos and club media are unchanged afterwards.

## Findings (no defect, nothing changed)

1. **Another person's booking or payment page answers HTTP 200 with the not-found page, not a 404 status.**
   - Nothing leaks: the page shows only "This page does not exist, or it is not available to your account".
   - A true 404 status would be tidier for monitoring. Low priority.
2. **Defence in depth confirmed.** A test was run that let any signed-in person read every booking (a permissive RLS policy), and another player **still** saw "not found" on the player's booking page: the page also filters on the signed-in player. That is why the journey's control is a role escalation instead.
3. **`/admin/monitoring` is not found for everyone, admins included.** That is expected while monitoring is not configured. Confirm on staging.
4. **`/levels` and `/delete-account` are public.** That is consistent with the store requirement that deletion be explained without signing in. `/levels` is the public level guide.

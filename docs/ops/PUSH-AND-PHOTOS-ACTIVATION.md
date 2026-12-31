# Production: switching phone notifications and photos on, and stopping them (prepared 30 Dec, nothing done)

Both start switched off by the rollout. Each has its own GO. **Stops: `switches/push-STOP.sql`, `switches/photos-STOP.sql`**, pasted in
Supabase's SQL Editor; they work at once and need no deployment. Tested on a rolled-out copy (`switches.sh`).

## Phone notifications
Order matters: the website and the production apps first, the database switch last.
| # | Where | Do | Check |
|---|---|---|---|
| 1 | Expo | production app `app.matchslot.mobile`: APNs key and FCM key present (Aux checks) | Aux says so |
| 2 | Vercel `courtbook`, Production | `EXPO_ACCESS_TOKEN` (own token for production), `SUPABASE_PUSH_SENDER_JWT` (made for the LIVE project, role `push_sender` as on staging), then `PUSH_ENABLED` = `1`; redeploy the same commit | the deployment is ready; the database switch is still off, so nothing is sent |
| 3 | Supabase LIVE → Vault | `push_cron_secret` = the exact CRON_SECRET of Vercel (32+ characters); `push_send_url` = `https://matchslot.app/api/internal/push/send` | `push-status.sql`: rows 2–6 good |
| 4 | GO `production push on` | `push-on.sql` | `push_delivery on` |
| 5 | Two phones | a game message arrives; the tap opens it; read on one phone, gone on the other | by eye |
| 6 | after 5 minutes, then daily for a week | `push-status.sql` row 8 | `0 / 0` |

Stop: `push-STOP.sql`. If it must stay off: `PUSH_ENABLED` = `0` too. Bell and Messages go on working. Nothing queued is sent later
than 24 hours after it was made.

## Photos
| # | Where | Do | Check |
|---|---|---|---|
| 1 | Google Cloud, workload identity provider | its condition admits only staging's preview today. Add production: `owner:paul-bc50:project:courtbook:environment:production`, exactly. The binding of the service account the same | the read-only check in `docs/photos/GCLOUD-READONLY-CHECK.md` |
| 2 | Google Cloud | free trial still running? If it became a paid account: quotas lowered and the spending cut-off armed first (`PROFILE-PHOTO-ACTIVATION-090.md`) | stop if not |
| 3 | Vercel `courtbook`, Production | the four `GCP_…` values (identifiers, not secrets), `NEXT_PUBLIC_PHOTO_UPLOADS` = `on`; redeploy the same commit | admin page address `/api/admin/photo-screening?probe=vision` answers ready |
| 4 | GO `production photos on` | `photos-on.sql` | `photo_uploads_paused off` |
| 5 | One phone | add a photo, see it on a second account in a shared game, remove it | by eye |

At most 500 screenings a day, then "try again tomorrow". Without a screening answer nothing is published.
Stop: `photos-STOP.sql`. One bad photo: Admin → Reports → hide; the stop isn't needed for that.

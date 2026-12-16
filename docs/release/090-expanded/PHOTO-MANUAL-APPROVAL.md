# Profile photos at launch: manual approval, no external screening (proposal for Main)

Aux, 16 Dec. This is Paul's decision 7. **Uploads stay off.** Nothing here switches them on. This is a proposal for Main, who owns the backend and the website route.

## What Paul asked for

- One optional profile picture per user.
- The picture stays private until it is approved.
- A MatchSlot administrator approves or rejects it.
- Players can report a picture, and an administrator can remove it.
- No external automatic screening at launch.

## What already exists

Most of this was built in 0111 and then partly switched off by 0117.

**0111, manual pre-approval (3 Dec).** This is exactly Paul's design:
- `player_photos` holds only the approved picture, and it is the only table other players can read.
- A new upload goes to `player_photo_pending`: one row per player, seen only by the player and by photo moderators.
- `approve_player_photo(profile, version)` and `decline_player_photo` act on one exact version, under the player's lock. A stale version or a closing account is refused.
- Every decision is written to the append-only `photo_decisions`.

**0117, automatic screening (#222).** This version:
- made the website route publish directly after one external SafeSearch call;
- revoked `approve_player_photo` from every role;
- stopped creating pending rows.

It also added parts worth keeping: the photo rules agreement, the per-player removal epoch, the per-account limit, and the `photo_uploads_paused` switch, which is currently on.

**Reporting and removal** already work and are unchanged by this proposal: `report_content` with photo evidence, `moderator_hide_player_photo`, the player's own removal, and removal when an account is deleted.

**The app already handles the pending state.** `lib/playerPhoto.ts` reads the 0111 answer `{ version, state: "pending" }`. While a picture is pending, the profile says: "Waiting for approval. Other players see your current photo, or your initials, until then." So the app needs no change.

## Proposal: a migration owned by Main (next after 0150 and 0152)

1. **Upload path.** The website route `/api/player-photo` (POST):
   - keeps 0117's checks before storing: account refusals, pause, rules, per-account limit;
   - drops the SafeSearch call and the daily screening cap;
   - writes the image to `player_photo_pending`, at the version taken under the epoch ticket;
   - answers `{ version, state: "pending" }`.

   There is no external call, so no images leave MatchSlot's infrastructure.
2. **Approval.**
   - Grant `approve_player_photo` and `decline_player_photo` again, to photo moderators only (`is_photo_moderator`).
   - Keep the exact-version binding and the epoch check, so a picture removed after upload can never be published.
   - Require a fixed reason code on decline. Approve logs `approved`.
3. **Moderator queue.** The admin dashboard lists pending pictures, oldest first, with the player's name only. It offers Approve and Reject. A rejected player is told only: "Your photo wasn't approved. You can choose another."
4. **Visibility.** This is unchanged: `can_see_player_photo` and `player_photo` read only `player_photos`, the approved table.
5. **Reporting and removal.** Unchanged (above). A reported picture keeps its evidence copy under the existing retention rules.
6. **Switch.** `photo_uploads_paused` stays on, and the app keeps `EXPO_PUBLIC_PHOTO_UPLOADS` unset. Both are turned on only when Paul authorises it, after staging qualification.

## Qualification Aux will run once Main's migration exists

These run on a local database and on staging, never in production:
- A pending picture is never visible to another player, through any reader.
- Approve publishes exactly the reviewed version. A re-upload in the meantime is refused as stale.
- A decline leaves the previous approved picture in place.
- Removal and account deletion clear both the pending and the approved picture.
- A report keeps the evidence.
- A non-moderator cannot approve.
- The app's pending text shows, and turning uploads off restores "Profile photos are not available yet."

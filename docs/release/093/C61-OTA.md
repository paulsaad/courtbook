# c6.1 closed-test update (photo upload fix): release record

Status: **PUBLISHED 23 Dec 2026 22:22Z. Paul's photo upload test passed on both phones.** c6 binaries unchanged.

## What was published

| | |
|---|---|
| Source | `release/closedtest` = `1fd2cae6ce0e00298a0ad7430567f7c75a8e1289` (c6 `1f2adc83` fast-forwarded by Paul's GO; Main ACCEPT, #517 8009496107) |
| Change in the update | `mobile/lib/playerPhoto.ts`, `lib/diagnostics.ts`, `lib/crash.ts`; photo sent with expo-file-system `File.upload` (multipart, foreground) instead of FormData+expo/fetch (S8 root cause) |
| Database attestation | stage_attest **51437965159** (staging 0165, read 21:07:07Z), int record R `ad7b8b25` |
| Free check | **51442624445**: passed (both fingerprints matched, identity app.matchslot.mobile, first update on runtime 0.9.0) |
| Publish run | **51450823210**: success, 22:22:41Z |
| Channel and runtime | `closedtest`, runtime `0.9.0` |
| Message | `c6.1 photo upload fix [release/closedtest@1fd2cae]` |
| **iOS update** | ID `01a2a4ff-00f6-7772-a343-1065087f483d`, group `57bbbbda-fca5-40ee-92ed-19a8740a1149`, 22:21:45Z, for build 54b9f3e0 (fingerprint `25230d0ea3ab`) |
| **Android update** | ID `01a2a4ff-c3ff-7a03-822f-2decd8a86dc5`, group `26b7c8f4-ca9b-45b8-8c82-73a40d531a4d`, 22:22:35Z, for build d4be291c (versionCode 2, fingerprint `d86296ce1aed`) |

Profile shows the running update ID. A phone on `01a2a4ff-c3ff…` (Android) or `01a2a4ff-00f6…` (iOS) runs c6.1. "Built-in" means c6.

## Paul's real-device results (23 Dec, after publication)

| Phone | Build | Result |
|---|---|---|
| Samsung Galaxy A17 | Play internal, versionCode 2 | **S8 PASS**: profile photo uploaded and shown (was FAIL on c6) |
| iPhone 11 | TestFlight 0.9.0 (1) | **S8 PASS**: profile photo uploaded and shown |

Paul's report: "c6.1 has been successfully published, and I have confirmed that profile photo uploads work on both Android and iPhone."

## Rollback (needs Paul's GO; free)

Mobile update workflow, **Use workflow from `release/closedtest`**:
- action `rollback-to-built-in`, app `closedtest`, platform `all` (or one platform)
- Paul approves the `eas` gate.

Phones return to the c6 code on their second launch. To return to c6.1 later, republish from the same commit (`publish`), under a fresh attestation if more than 24 h have passed (rule F).

`rollback-to-previous` is not usable: there is no earlier update on this channel.

## Remaining real-device photo scenarios (not yet tested on a phone)

Simulated tests cover these (see PHOTO-QUALITY-101.md). Only a phone can show the native side. They are short and optional before testers are admitted. Not a repeat of the Android campaign.

| # | Phone | Scenario | Why a phone is needed |
|---|---|---|---|
| P1 | iPhone | Photo taken with the camera in HEIC (default iPhone setting), from the library | re-encoding HEIC to JPEG is native |
| P2 | either | Take a photo with the camera from Change photo | camera permission prompt and capture are native |
| P3 | either | Replace an existing photo, then remove it | server version change and cache refresh on a real network |
| P4 | Android | Large photo (12 MP or more) on mobile data | memory and upload time on a mid-range phone |
| P5 | either | Start an upload, switch Wi-Fi off before it finishes | native upload task error path ("We couldn't send your photo") |
| P6 | iPhone | Start an upload, send the app to the background immediately | `sessionType: foreground` stops on background; the app must say it failed, not hang |
| P7 | either | Other player in a shared game sees the new photo | second account, real cache |

Moderation rejection, server failure and session expiry cannot be safely triggered on staging by Paul; they stay simulated.

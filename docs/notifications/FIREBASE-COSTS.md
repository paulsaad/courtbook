# Firebase for push: architecture and cost boundaries (verified 7 Dec 2026, Aux)

This corrects the earlier action lists, which wrote "free (Spark plan)" without conditions. **Nothing is configured
externally by this document.**

## Architecture (prepared, not created)

| | Staging | Production |
|---|---|---|
| Firebase project | "MatchSlot Staging" (its own project ID) | "MatchSlot" (its own project ID) |
| Android app in it | `app.matchslot.mobile.staging` only | `app.matchslot.mobile` only |
| Client file | EAS file variable, environment *development* | EAS file variable, environment *production* |
| FCM v1 key | uploaded to Expo for the staging app only | uploaded to Expo for the live app only |
| Expo access token for the sender | staging Vault only | production Vault only |

The doctor and `check-firebase.mjs` refuse a build whose file and environment disagree.

These Firebase projects must not be the Google Cloud project used for photo screening (Vision). That project has
billing, a budget and a cut-off (VISION-CONFIG.md). Keeping the projects apart means:
- a Vision budget event can never disable push;
- push never needs billing.

## What each piece costs, and where it stops being free

| Piece | Price (verified source) | No charge only while |
|---|---|---|
| **FCM** (Firebase Cloud Messaging) | listed among Firebase's **no-cost products**. The Spark plan needs no payment information to use only the no-cost products (firebase.google.com/pricing; Firebase "pricing plans" doc) | both projects stay on **Spark**, with no billing account, and **only** FCM is used. Analytics stays off. Firestore, Storage, Functions, Hosting, Test Lab and Phone Auth stay off: on Blaze these have quotas and then Google Cloud prices |
| **Expo push service** | Expo's FAQ: no charge for sending through Expo's push service; limit **600 notifications per second per project** | our sender stays under 600/s (Main's sender batches; the pilot sends far less) |
| **APNs** (iOS) | included in the Apple Developer Program membership already paid | the membership is renewed |
| **EAS Build** | each build uses EAS build minutes (depends on the Expo plan) | not a push cost, but builds are not free in general |

**No longer written anywhere:** "all Firebase usage is free". If either project is upgraded to Blaze, for example to
use Cloud Functions, usage beyond the no-cost quotas is billed. That upgrade is Paul's decision and needs a budget
alert first.

## Checks when the projects are created (Paul, when authorized)
1. Analytics is **off**, and no billing account is attached.
2. The Firebase console shows the **Spark** plan for both projects.
3. Only the Firebase Cloud Messaging API (v1) is in use.
4. Neither project is the Vision project, and neither is linked to its billing account.

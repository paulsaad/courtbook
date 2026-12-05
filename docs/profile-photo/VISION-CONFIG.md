# Google Cloud Vision (SafeSearch) for photo screening: configuration, quotas and cost controls

Prepared 5 Dec for Paul's **separate authorization**. Nothing here is done. Uploads stay paused until screening is
reviewed, configured and tested, and resuming them is its own approval.

What the code needs: one environment variable, `PHOTO_SCREENING_KEY`, on the **staging** website only. The server
sends one request per upload to `https://vision.googleapis.com/v1/images:annotate`, with one feature
(`SAFE_SEARCH_DETECTION`), a 640 px JPEG copy (never the original), and the key in the `x-goog-api-key` header (never
in a URL). No key, or a key shorter than 20 characters, means "screening unavailable": nothing is sent and nothing is
published (`src/lib/playerPhoto/screening.ts`).

## Cost
- Google's price (checked 5 Dec on cloud.google.com/vision/pricing): SafeSearch is free for the first 1,000 images a
  month, then $1.50 per 1,000.
- Our own cap: at most 500 screenings a day across all users (`take_photo_screening_unit(500)`, a constant in code).
  Worst case at the cap: about 15,000 a month, so about $21 a month. A pilot will most likely stay inside the free 1,000.
- A **leaked key is not bound by our cap**, only by Google's quota. That is why step 5 lowers it.

## Steps (Paul, in the Google Cloud console; each needs authorization)
1. **Project.** Create a new project used only for this: `matchslot-photo-screening-staging`. A separate project keeps
   this key and its bill apart from anything else (Firebase for push later is a different project).
2. **Billing.** Link a billing account. This is the purchase step.
3. **API.** APIs & Services → Library → **Cloud Vision API** → Enable. Enable nothing else.
4. **Key.** APIs & Services → Credentials → Create credentials → API key. Then **Edit API key**:
   - Name: `matchslot-staging-photo-screening`.
   - **API restrictions → Restrict key → Cloud Vision API** only.
   - Application restrictions: leave **None**. Vercel's outgoing addresses are not fixed, so an IP restriction would
     block our own server. This is why step 5 matters.
   - Copy the key once. Do not paste it in chat, email, GitHub or a document.
5. **Quota (bounds a leaked key).** IAM & Admin → Quotas → filter "Cloud Vision API" → **Requests per minute** → Edit
   → set **10**. Google's default is 1,800 a minute. At 10 a minute (14,400 a day) a leaked key costs at most about $20 a day, and
   our own traffic (at most 500 a day) is never near it.
6. **Budget alert.** Billing → Budgets & alerts → Create: scope this project, **$10 a month**, alerts at 50%, 90% and
   100% to Paul's email. A budget only warns: it does **not** stop spending. Step 5 is the hard bound.
7. **Vercel (staging only).** Vercel → project **courtbook-staging** → Settings → Environment Variables → Add:
   - Key `PHOTO_SCREENING_KEY`, value the key, **Sensitive**;
   - Environment: **Preview**, branch **staging-web** only. Never Production, never Development.
   - A variable takes effect at the next deployment of staging-web (with the next authorized deployment; no separate
     redeploy is needed if one is planned).
8. **Tell Main "key added"** (not the key). With uploads still paused, Main checks that an upload still answers
   `uploads_paused` and that nothing reaches Google (Vision API → Metrics shows no requests).

## After configuration (separate approvals, in this order)
1. Staging screening test with uploads still paused: the route's fail-closed paths and the daily cap (no images of
   people needed; the test images are generated).
2. Resume uploads on staging (`supabase/recovery/0111_resume_photo_uploads.sql`, its own approval), test on the two
   phones: an ordinary photo is published; a refused one shows the server's sentence; removal works.
3. Production: only through a reviewed release, with its own key in its own project.

## Rotating or revoking
Credentials → the key → **Regenerate** (or Delete), then replace `PHOTO_SCREENING_KEY` in Vercel and deploy. While no
valid key is set, uploads are refused as "screening unavailable": nothing unscreened is ever published.

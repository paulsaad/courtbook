# Photo policy coverage: what is detected automatically, and what is enforced by reports (5 Dec)

The agreed policy prohibits:
- explicit and nude content;
- hateful imagery;
- graphic violence;
- political propaganda.

Ordinary photos are allowed (sports, cars, animals, landscapes, cartoons, logos). Nothing here claims a detection
capability the provider does not document.

## What each layer does

| Prohibited | Automatic, before publication (Google SafeSearch, as built in #254) | After publication |
|---|---|---|
| Nudity, sexually explicit | **Yes**: `adult` (refused at POSSIBLE+), `racy` (VERY_LIKELY) | reports, admin removal |
| Graphic violence | **Yes**: `violence` (refused at LIKELY+) | reports, admin removal |
| Hateful imagery (symbols, slogans) | **No.** SafeSearch has no hate category | reports → admins notified at once (Activity) → admin removal |
| Political propaganda, party symbols | **No.** No mainstream image API detects it reliably | reports → admins notified → admin removal |

**Always, for every category:**
- the one-time rules agreement, recorded and enforced by the server;
- in-app reporting, with every admin notified on the first report about a photo (one unread notice at a time; nothing hidden automatically);
- administrator removal, which keeps the evidence copy and logs the action;
- blocking: a blocked player never sees the photo;
- low exposure: a photo is visible only to the player and the players of a shared game, never public.

## Options for automatic hate-symbol detection (not built; a decision for Paul)

| Option | What it adds (provider documentation) | Cost and privacy |
|---|---|---|
| **A. Keep SafeSearch only (current design)** | nothing beyond the table above | lowest; the privacy terms already reviewed |
| **B. Add Amazon Rekognition `DetectModerationLabels`**, refusing its `Hate Symbols` labels | Rekognition's moderation taxonomy includes **Hate Symbols** (L2: Nazi Party, White Supremacy, Extremist) | a second processor; about $1 per 1,000 images; **the AWS AI-services opt-out is mandatory** (images may otherwise be stored and used to improve the service). Detects specific known symbol families only, not hate in general |
| **C. Replace SafeSearch with Azure AI Content Safety (image)** | four image categories: **Hate**, SelfHarm, Sexual, Violence, with severity levels | one processor instead of Google; the terms need the same privacy review; "Hate" is a model judgement, to calibrate |
| D. OpenAI omni-moderation | **not useful here**: for images it classifies only violence, self-harm and sexual; hate is text-only | — |

**Political propaganda: no option detects it.** It stays reports and administrative enforcement in every option.
This is stated in the privacy text and the App Review notes.

**Decided (Paul, 5 Dec): A.** SafeSearch for explicit, nude and graphically violent content; reports, immediate admin notification and administrative removal for hateful imagery and political propaganda. **Not every prohibited photo is detected automatically**: privacy text, rules and App Review notes say so. Reasons:
- The exposure is low: photos are seen only by game partners.
- The gaps are covered by reports with immediate admin notice, and by removal.
- A second processor adds cost, privacy review and a new fail-closed dependency.
- Revisit B or C if reports of hateful photos actually occur, or before public launch if App Review asks.

**The code is ready for either:** `screenDecision` takes one provider's answer. A second check would be a second
pure decision function, called after the first passes, under the same cap (one more billable unit per photo).

## Sources (checked 5 Dec)
- Amazon Rekognition moderation labels: https://docs.aws.amazon.com/rekognition/latest/dg/moderation-api.html
- Azure AI Content Safety, Analyze Image: https://learn.microsoft.com/en-us/rest/api/contentsafety/image-operations/analyze-image
- OpenAI moderation (input types per category): https://openai.com/index/upgrading-the-moderation-api-with-our-new-multimodal-moderation-model/
- Google SafeSearch categories: proposal §3–§4 (`AUTOMATIC-SCREENING-PROPOSAL.md`)

/**
 * Profile photo texts: the app's exact sentences (mobile/lib/playerPhoto.ts PHOTO_TEXT and PhotoCropper CROP_TEXT on
 * aux/093-photo-ux 0aeffc7c, Paul's approved wording, 18 Dec). Keep them identical on both.
 *
 * The flow: first photo → two short lines above "Add photo"; that tap records the agreement and opens the picker → crop
 * ("Use photo" / "Cancel") → "Saving…" → the new photo, with nothing said about the automatic check. The route's own
 * sentences (paused, screening, limits) are shown as sent: they are one source for the website and both apps.
 */
export const PHOTO_TEXT = {
  // first photo (rules not yet agreed): two lines, "Photo rules" is a link to the full rules
  firstLine: "Use a photo suitable for everyone to see.",
  consentLead: "By adding a photo, you agree to our ",
  fullRules: "Photo rules",
  add: "Add photo",
  change: "Change photo",
  remove: "Remove photo",
  removeTitle: "Remove your photo?",
  removeBody: "Others will see your initials instead.",
  removeConfirm: "Remove",
  cancel: "Cancel",
  saving: "Saving…",
  removing: "Removing…",
  saved: "Photo saved.",
  removed: "Photo removed.",
  // the crop step (the app's CROP_TEXT; "Drag and pinch" on a phone, the website also takes a mouse)
  cropTitle: "Your photo",
  cropHint: "Drag and zoom to fit.",
  cropArea: "Your photo. Drag or use the arrow keys to move it.",
  zoom: "Zoom",
  use: "Use photo",
  // the app's fallbacks, for failures that have no sentence from the server
  rulesFailed: "Something went wrong. Try again.",
  offline: "You're offline. Try again when you're connected.",
  tooLarge: "That photo is too large. Try another one.",
  notImage: "We can't open that photo. Try another one.",
  failed: "Couldn't save your photo. Your current photo hasn't changed.",
  removeFailed: "Your photo couldn't be removed. Try again.",
  // legacy states (0111 pre-approval), shown only if a server still reports them
  pending: "Waiting for approval. Other players see your current photo, or your initials, until then.",
  declined: "Your new photo wasn't approved. You can choose another one.",
};

/** #222: the full photo rules (wording pending legal review), behind the "Photo rules" link. The agreement is recorded
 *  on the server (accept_photo_rules) and the route refuses an upload without it (claim_photo_screening). */
export const PHOTO_RULES = {
  title: "Photo rules",
  allowed: "Your profile photo can be almost anything: you, your sport, your team's logo, a pet, a landscape, a car or a cartoon. Normal sportswear and swimwear are fine.",
  forbidden: "Not allowed: nudity or sexually explicit material, graphic violence, hateful content or symbols, and political propaganda or political party symbols.",
  checks: "Photos are checked automatically, but the check can't catch everything. Other players can report a photo, and we remove photos that break these rules.",
};

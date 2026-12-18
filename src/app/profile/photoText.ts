/**
 * Profile photo texts. Shared with the app (#194): the app keeps the same sentences (mobile/lib/playerPhoto.ts PHOTO_TEXT,
 * Aux). Photo UX (18 Dec, Paul): no explanation before choosing a photo. The flow is choose → crop → save; the crop
 * step carries one line of rules, and the full rules open from it. The automatic check runs on Save, unannounced; the
 * privacy notice (/privacy) still describes it in full.
 */
export const PHOTO_TEXT = {
  pending: "Waiting for approval. Other players see your current photo, or your initials, until then.",
  declined: "Your new photo wasn't approved. You can choose another one.",
  cropTitle: "Your photo",
  cropArea: "Your photo. Drag or use the arrow keys to move it.",
  zoom: "Zoom",
  // the app's one-line rule (mobile PHOTO_TEXT.rules), and what Save means
  rulesShort: "Use a photo that's fine for everyone to see. No nudity or sexual content, violence, hate or political content. Saving means you agree to the",
  rulesLink: "photo rules",
  save: "Save",
  cancel: "Cancel",
  saving: "Saving…",
  saved: "Photo saved.",
  unreadable: "That file is not a photo we can read. Try a JPEG, PNG or WebP.",
  prepareFailed: "That photo couldn't be prepared. Try another one.",
  tooLarge: "That photo is too large. Please pick a smaller one.",
  offline: "No connection. Your photo was not changed.",
  failed: "Your photo could not be saved. Please try again.",
  removeFailed: "Your photo could not be removed. Please try again.",
};

/** #222: the full photo rules (wording pending legal review). Agreement is recorded on the server (accept_photo_rules,
 *  on Save) and the server refuses an upload without it (claim_photo_screening: rules_not_accepted). */
export const PHOTO_RULES = {
  title: "Photo rules",
  allowed: "Your profile photo can be almost anything: you, your sport, your team's logo, a pet, a landscape, a car or a cartoon. Normal sportswear and swimwear are fine.",
  forbidden: "Not allowed: nudity or sexually explicit material, graphic violence, hateful content or symbols, and political propaganda or political party symbols.",
  checks: "Photos are checked automatically, but the check can't catch everything. Other players can report a photo, and we remove photos that break these rules.",
};

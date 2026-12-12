/** WS5 (0.9.0, draft 0153): the onboarding states in plain words (shared by the admin and the club's set-up page). */
export const STATE_LABEL: Record<string, string> = {
  draft: "Draft: setup not started",
  incomplete: "Incomplete: required items missing",
  ready_for_review: "Ready for MatchSlot's review",
  approved: "Approved, not yet published",
  published: "Published: players can see and book it",
  unpublished: "Temporarily hidden from players",
};

/** Draft 0145 booking notes: limits and the server's refusals in words (the server decides; these only explain). */
export const NOTE_MAX = 500;
const TEXT: Record<string, string> = {
  note_empty: "Write something first.",
  note_too_long: `A note can be at most ${NOTE_MAX} characters.`,
  too_many_notes: "This booking already has 50 notes.",
  too_late_ask_owner: "Only its author can withdraw a note, within 24 hours. Ask the owner.",
  customer_removed: "This customer's details were removed: no new notes can be added.",
  request_conflict: "That note was already sent differently. Close the booking and open it again.",
  forbidden: "You no longer have access to this club's notes.",
};
export function noteErrorText(code: string | undefined): string {
  if (code) for (const k of Object.keys(TEXT)) if (code.includes(k)) return TEXT[k];
  return "That didn't work. If you're not sure the note was saved, pull down to refresh before writing it again.";
}

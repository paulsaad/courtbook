import { tr } from "../i18n";
import type { DeskBooking, DeskMark } from "./types";

/**
 * Review 10 Dec (#401): one meaning per word, the same on the calendar, the booking screen and Find.
 *
 *   Confirmed   ●  booked, not started or under way, nobody registered as arrived
 *   Arrived     ✓  the desk registered the guest's arrival (desk_marks.arrived_at); the time has not ended
 *   Played      ■  the time has ended AND the desk registered the arrival
 *   Completed   ◆  the server closed the booking as completed (status "completed"), whatever the desk registered
 *   Ended       ◇  the time has ended, not completed by the server, and no arrival was registered: it is NOT
 *                  called Played, because nobody recorded that the guest came
 *   No-show     ○  marked no-show (status, or desk_marks.no_show_at)
 *   On hold     ◐  waiting for the player's online payment (status "pending")
 *   Cancelled   ✕
 *
 * None of these says anything about money: whether anything was collected is the server's ledger (Money), never a
 * booking state. "Arrived" and "Played" record presence only.
 */
export type BookingStateKey = "confirmed" | "arrived" | "played" | "completed" | "ended" | "no_show" | "hold" | "cancelled";

export const STATE_WORDS: Record<BookingStateKey, { word: string; mark: string }> = {
  confirmed: { word: "Confirmed", mark: "●" },
  arrived: { word: "Arrived", mark: "✓" },
  played: { word: "Played", mark: "■" },
  completed: { word: "Completed", mark: "◆" },
  ended: { word: "Ended · arrival not recorded", mark: "◇" },
  no_show: { word: "No-show", mark: "○" },
  hold: { word: "On hold", mark: "◐" },
  cancelled: { word: "Cancelled", mark: "✕" },
};

export function bookingState(b: Pick<DeskBooking, "status" | "end_at">, mark: Pick<DeskMark, "arrived_at" | "no_show_at"> | undefined, now: number): BookingStateKey {
  if (b.status === "cancelled") return "cancelled";
  if (b.status === "pending") return "hold";
  if (b.status === "no_show" || mark?.no_show_at) return "no_show";
  if (b.status === "completed") return "completed";
  const ended = Date.parse(b.end_at) <= now;
  if (mark?.arrived_at) return ended ? "played" : "arrived";
  return ended ? "ended" : "confirmed";
}

/** WS7 (24 Dec): the word is translated on its own; "● Confirmed" as a whole matched no catalogue entry (calendar cards, day list). */
export const stateText = (k: BookingStateKey) => `${STATE_WORDS[k].mark} ${tr(STATE_WORDS[k].word)}`;

import { ERRORS } from "@shared/types";
/** Draft 0147 per-staff close: the server's refusals in words. */
export function closeErrorText(code: string | undefined): string {
  if (code?.includes("forbidden")) return "You can see only your own row for today. Owners and managers see the whole club.";
  // #439 WS14: the money window is the server's (owner: any day; manager: the last 93 club days); a future day is bad_range
  if (code?.includes("outside_money_window")) return ERRORS.outside_money_window;
  if (code?.includes("bad_range")) return "That day can't be shown: it hasn't happened yet.";
  return "Couldn't read the day. Pull down to try again.";
}

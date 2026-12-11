/** Draft 0147 per-staff close: the server's refusals in words. */
export function closeErrorText(code: string | undefined): string {
  if (code?.includes("forbidden")) return "You can see only your own row for today. Owners and managers see the whole club.";
  if (code?.includes("bad_range")) return "That day can't be shown (the last 93 days at most).";
  return "Couldn't read the day. Pull down to try again.";
}

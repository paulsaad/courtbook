import { useEffect, useState } from "react";
import { View } from "react-native";
import { Empty } from "../StateView";
import { useDesk } from "../../lib/desk/context";
import { classify } from "../../lib/errors";
import { useAnnounce } from "../../lib/announce";

type FailedRead = { kind: "error"; message: string } | { kind: "unavailable"; reason: string };

/**
 * Campaign C6 (16 Dec): the club's own read (club, courts), a booking's day or a closure could not be read — no
 * connection, a server error, a function this server does not have yet, or the account is no longer staff here.
 * Said in words with Try again, using the existing empty-state component (no new design). Before: New booking and
 * Close a court spun for ever, the Overview said "This club has no courts yet", Booking and Closure said "moved or
 * cancelled" / "no longer there", Calendar and Settings had no way to retry.
 * Review of the candidate (D5, D6, D2): announced to screen readers as an alert (as ErrorState is); "offline" decided
 * by the app's own classifier, never by a word in a server message; a missing server function says "not available
 * yet", not "try again in a moment"; Try again is busy while it runs, so repeated taps send one read.
 * An access refusal is handed to the workspace, which re-reads the memberships (as every other desk read does).
 */
export function ClubReadFailed({ read, onRetry, what = "this club" }: { read?: FailedRead; onRetry: () => Promise<unknown> | void; what?: string }) {
  const d = useDesk();
  const message = read?.kind === "error" ? read.message : undefined;
  useEffect(() => { if (message) d.onRefusal(message); }, [message]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const missing = read?.kind === "unavailable";
  const offline = !!message && classify({ message }).kind === "network";
  const title = missing ? "Not available yet" : offline ? "You're offline" : `Couldn't open ${what}`;
  // (second review) the server's reason names internal contracts: staff get a plain sentence instead
  const body = missing ? "This part of the club workspace isn't on this server yet." : offline ? "Connect to the internet, then try again." : "It couldn't be read just now. Try again in a moment.";
  useAnnounce(`${title}. ${body}`);
  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try { await onRetry(); } finally { setBusy(false); }
  };
  return (
    <View accessibilityRole="alert" style={{ flex: 1 }}>
      <Empty title={title} body={body} action={busy ? "Trying again…" : "Try again"} onAction={() => void retry()} />
    </View>
  );
}

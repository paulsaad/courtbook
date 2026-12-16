import { useEffect } from "react";
import { Empty } from "../StateView";
import { useDesk } from "../../lib/desk/context";

/**
 * Campaign C6 (16 Dec): the club's own read (club, courts) failed — no connection, a server error, or the account is
 * no longer staff here. Said in words with Try again, using the existing empty-state component (no new design).
 * Before: New booking and Close a court stayed on "Opening the desk…" / "Loading…" for ever, the Overview said
 * "This club has no courts yet", and the Calendar said "Couldn't open this club." with no way to retry.
 * An access refusal is handed to the workspace, which re-reads the memberships (as every other desk read does).
 */
export function ClubReadFailed({ message, onRetry, what = "this club" }: { message?: string; onRetry: () => void; what?: string }) {
  const d = useDesk();
  useEffect(() => { if (message) d.onRefusal(message); }, [message]);   // eslint-disable-line react-hooks/exhaustive-deps
  const offline = !!message && /network|fetch|timeout|aborted|connection/i.test(message);
  return (
    <Empty
      title={offline ? "You're offline" : `Couldn't open ${what}`}
      body={offline ? "Connect to the internet, then try again." : "It couldn't be read just now. Try again in a moment."}
      action="Try again" onAction={onRetry}
    />
  );
}

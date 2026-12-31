import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ReportRow } from "./ReportRow";
import { ReportSheet } from "./game/SafetySheets";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { serverSource, type RpcClient } from "../lib/desk/source";
import { REPORT_REASONS, reportArgs, reportContent } from "../lib/safety";

/**
 * Paul (16 Dec): "Report this club", the existing moderation flow (report_content, 0152's kind 'club'; MatchSlot's
 * reports queue). Signed-in players only; never shown to the club's own staff (the server refuses them too). Reasons
 * are the ordinary ones: the profile-photo reason is for players.
 */
export const CLUB_REPORT_REFUSED: Record<string, string> = {
  bad_target: "You work at this club, so you can't report it here. Contact MatchSlot from Help instead.",
  not_found: "This club isn't on MatchSlot any more.",
};

export function ClubReport({ clubId, clubName }: { clubId: string; clubName: string }) {
  const session = useSession();
  const id = session.status === "signed-in" ? session.session.user.id : null;
  const [open, setOpen] = useState(false);
  // the same list (and cache entry) as the Profile entry to club mode
  const mine = useQuery({
    queryKey: ["desk", id, "server", "entry"], enabled: !!id, staleTime: 5 * 60_000,
    queryFn: () => serverSource(supabase as unknown as RpcClient).memberships(),
  });
  if (!id || mine.isPending) return null;   // never shown to staff for a moment while their clubs load
  if (mine.data?.kind === "ok" && mine.data.value.some((m) => m.club_id === clubId)) return null;
  return (
    <>
      <ReportRow label="Report this club" onPress={() => setOpen(true)} testID="report-club" />
      <ReportSheet key={`report-club-${id}`} visible={open} what={clubName} reasons={REPORT_REASONS} onClose={() => setOpen(false)}
        onSend={async (choice, note) => {
          const a = reportArgs(choice, note);
          const f = await reportContent("club", clubId, a.reason, a.note);
          return f ? CLUB_REPORT_REFUSED[(f as { reason?: string }).reason ?? ""] ?? f.message : null;
        }} />
    </>
  );
}

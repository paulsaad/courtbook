import { useState } from "react";
import { ClubReadFailed } from "../../components/desk/ClubReadFailed";
import { Alert, ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Loading } from "../../components/StateView";
import { Card, SampleBanner } from "../../components/desk/ui";
import { requireClub } from "../../components/desk/RequireClub";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { hm } from "../../lib/desk/calendar";
import { dayKey, dayLabel, minuteOf } from "../../lib/desk/format";
import { color, space } from "../../lib/theme";

/**
 * One court closure, read afresh from the server (15 Dec, WS6). The calendar opens this instead of a dialog straight
 * away: the closure is identified in full (court, date, time, reason, weekly or one-off) before anything can be removed,
 * so the wrong closure is not removed by a mistaken tap on a small cell. Reopening stays two steps (button, then
 * confirm) and stays the server's decision (blocks: staff delete). Any staff of the club, as closing.
 */
function ClosureDetails() {
  const d = useDesk();
  const router = useRouter();
  const qc = useQueryClient();
  const club = d.club!;
  const { id } = useLocalSearchParams<{ id: string }>();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const q = useQuery({ queryKey: deskKey(d, "closure", id), enabled: !!id, queryFn: () => d.source.closure(club.club_id, String(id)) });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const c = info.data?.kind === "ok" ? info.data.value : null;
  const tz = c?.club.timezone ?? "Asia/Beirut";
  if (q.isLoading || info.isLoading) return <Loading label="Reading the closure" />;
  if (q.data?.kind === "error" && q.data.message === "forbidden") { d.onRefusal("forbidden"); return null; }
  // C6: a failed read is not "no longer there" (nobody reopened it); said as such, with Try again
  const failed = !done ? (q.data && q.data.kind !== "ok" ? q.data : info.data && info.data.kind !== "ok" ? info.data : null) : null;
  if (failed) return <ClubReadFailed what="this closure" message={failed.kind === "error" ? failed.message : undefined} onRetry={() => { void q.refetch(); void info.refetch(); }} />;
  const b = q.data?.kind === "ok" ? q.data.value : null;
  if (!b || done) {
    return (
      <View style={{ padding: space.lg, gap: space.md }} testID="closure-gone">
        <Text accessibilityRole="header" variant="heading">{done ?? "This closure is no longer there"}</Text>
        <Text>{done ? "The calendar has been read again." : "Someone may have reopened it already. The calendar has been read again."}</Text>
        <Button label="Back to the calendar" onPress={() => router.back()} testID="closure-back" />
      </View>
    );
  }
  const court = c?.courts.find((k) => k.id === b.court_id)?.name ?? "Court";
  const day = dayKey(new Date(b.start_at), tz);
  const from = minuteOf(b.start_at, day, tz), to = minuteOf(b.end_at, day, tz);
  const past = Date.parse(b.end_at) <= Date.now();
  const may = offers(club.rank, "close_court") && !past;
  const reopen = () => Alert.alert(`Reopen ${court}?`, `${dayLabel(day)}, ${hm(from)}–${hm(to)}. The closure is removed and the time can be booked again.`, [
    { text: "Keep it closed", style: "cancel" },
    { text: "Reopen", style: "destructive", onPress: async () => {
      setBusy(true);
      const r = await d.source.reopenCourt(club.club_id, b.id);
      setBusy(false);
      void qc.invalidateQueries({ queryKey: deskKey(d, "day") });
      void qc.invalidateQueries({ queryKey: deskKey(d, "closure", id) });
      if (r.kind === "ok") setDone(r.value === "removed" ? `${court} is open again` : "Already reopened");
      else if (r.kind === "error" && r.message === "forbidden") { Alert.alert("Not allowed", "This account can no longer change this club's calendar."); d.onRefusal("forbidden"); }
      else Alert.alert("Couldn't confirm", "Nothing is repeated. Go back to the calendar: it is read again and shows whether the court is open.");
    } },
  ]);
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }} testID="closure-details">
      <SampleBanner />
      <Card>
        <Text accessibilityRole="header" variant="heading">{court} is closed</Text>
        <Text>{dayLabel(day)}</Text>
        <Text variant="title" testID="closure-time">{hm(from)}–{hm(to)}</Text>
        <Text style={{ color: color.muted }}>{b.reason ?? "No reason given"}</Text>
        {b.weekly ? <Text variant="caption" style={{ color: color.muted }}>One date of a weekly closure. Reopening frees this date only; the other weeks stay closed.</Text> : null}
        <Text variant="caption" style={{ color: color.muted }}>Players see this time as not free. Bookings are never inside a closure.</Text>
      </Card>
      {may ? <Button label="Reopen this time" variant="danger" onPress={reopen} busy={busy} accessibilityHint="Asks for confirmation before the closure is removed" testID="closure-reopen" /> : null}
      {past ? <Text style={{ color: color.muted }}>This closure has ended.</Text> : null}
      <Button label="Back to the calendar" variant="secondary" onPress={() => router.back()} testID="closure-back" />
    </ScrollView>
  );
}
export default requireClub(ClosureDetails, "close_court");

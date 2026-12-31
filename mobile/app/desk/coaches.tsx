import { useState } from "react";
import { Alert, RefreshControl, ScrollView, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { requireClub } from "../../components/desk/RequireClub";
import { Card, NotYet, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { Button } from "../../components/Button";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { usePullRefresh } from "../../lib/pullRefresh";
import { deskKey, useDesk } from "../../lib/desk/context";
import { isArabic, perHour, tr } from "../../lib/i18n";
import { decideClubCoach, readClubCoaches, type ClubCoach, type Done } from "../../lib/desk/manage";
import type { RpcClient } from "../../lib/desk/source";
import { useSportName } from "../../lib/sports";
import { supabase } from "../../lib/supabase";
import { color, space } from "../../lib/theme";

/**
 * Coaches listed at the club, from the phone (Paul 22 Dec: club management parity with the website, even for rare
 * actions). Coaches ask to be listed from their own profile; here the club approves or declines a request, or removes a
 * listed coach (asked first). Same server calls and rules as the website's club settings → Coaches.
 */
const client = supabase as unknown as RpcClient;

function Coaches() {
  const d = useDesk();
  const club = d.club!;
  const sportName = useSportName();
  const q = useQuery({ queryKey: deskKey(d, "club-coaches"), enabled: !d.useSample, queryFn: () => readClubCoaches(client, club.club_id) });
  const pull = usePullRefresh(() => q.refetch());
  const [busy, setBusy] = useState<string | null>(null);
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const decide = async (k: ClubCoach, approve: boolean, done: string) => {
    setBusy(k.coach_id);
    const r: Done = await decideClubCoach(client, club.club_id, k.coach_id, approve);
    setBusy(null);
    setOut(r.ok ? { ok: true, text: done } : { ok: false, text: r.text });
    void q.refetch();
  };
  const remove = (k: ClubCoach) => Alert.alert(`Remove ${k.name ?? "this coach"}?`, "They are no longer listed at the club. Their own lessons and clients do not change.", [
    { text: "Keep", style: "cancel" },
    { text: "Remove", style: "destructive", onPress: () => void decide(k, false, "Removed from the club's coaches.") },
  ]);

  if (d.useSample) return <View style={{ padding: space.lg }}><SampleBanner /><NotYet title="Not in the sample club" body="Coaches are managed on a real club only." /></View>;
  if (q.isLoading) return <Loading label="Loading the club's coaches" />;
  if (!q.data?.ok) return <View style={{ padding: space.lg }}><NotYet title="Couldn't read the coaches" body={q.data?.text ?? "Check the connection and try again."} /><Button variant="secondary" label="Try again" onPress={() => void q.refetch()} /></View>;
  const list = q.data.value;
  const pending = list.filter((k) => k.status === "pending"), listed = list.filter((k) => k.status === "approved");
  const line = (k: ClubCoach) => [k.sports.map((s) => tr(sportName(s))).join(isArabic ? "، " : ", "), k.price_usd != null ? perHour(`$${k.price_usd.toFixed(0)}`) : null].filter(Boolean).join(" · ");
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-coaches"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      {out ? <Text accessibilityRole="alert" style={{ color: out.ok ? color.cedar : color.danger }} testID="coaches-outcome">{out.text}</Text> : null}
      <SectionTitle>{`Asking to be listed (${pending.length})`}</SectionTitle>
      {pending.length === 0 ? <Text variant="secondary">No requests. Coaches ask from their own profile.</Text> : pending.map((k) => (
        <Card key={k.coach_id}>
          <Text variant="strong" noTranslate>{k.name ?? "Coach"}</Text>
          <Text variant="secondary">{line(k)}</Text>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Button label="Approve" busy={busy === k.coach_id} onPress={() => void decide(k, true, "Approved: the coach is listed at the club.")} testID={`coach-approve-${k.coach_id}`} />
            <Button variant="secondary" label="Decline" disabled={busy === k.coach_id} onPress={() => void decide(k, false, "Declined.")} testID={`coach-decline-${k.coach_id}`} />
          </View>
        </Card>
      ))}
      <SectionTitle>{`Listed at the club (${listed.length})`}</SectionTitle>
      {listed.length === 0 ? <Text variant="secondary">No coaches listed yet.</Text> : listed.map((k) => (
        <Card key={k.coach_id}>
          <Text variant="strong" noTranslate>{k.name ?? "Coach"}</Text>
          <Text variant="secondary">{line(k)}</Text>
          <Button variant="quiet" label="Remove" busy={busy === k.coach_id} onPress={() => remove(k)} testID={`coach-remove-${k.coach_id}`} />
        </Card>
      ))}
    </ScrollView>
  );
}

export default requireClub(Coaches);

import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { requireClub } from "../../components/desk/RequireClub";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { Card, NotYet, Row, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { NO_OWNER_TEXT, onboardingLines, STATE_WORDS } from "../../lib/desk/setup";
import { useSportName } from "../../lib/sportNames";
import { space } from "../../lib/theme";

/**
 * Club settings on the phone: everything readable by every rank; edits stay on the website until Main's C1 moves
 * courts and prices behind database functions (D6). The phone never writes these tables directly.
 */
function Settings() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const sportName = useSportName();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const manager = offers(club.rank, "settings_edit");
  // WS11: the club's onboarding as the server derives it (draft 0153); approval and publication are MatchSlot's
  const onb = useQuery({ queryKey: deskKey(d, "onboarding"), enabled: manager, queryFn: () => d.source.onboarding(club.club_id) });
  if (info.isLoading) return <Loading />;
  if (info.data?.kind !== "ok") return <View style={{ padding: space.lg }}><Text>Couldn't read the club.</Text></View>;
  const { club: c, courts } = info.data.value;
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-settings">
      {d.useSample ? <SampleBanner /> : null}
      {offers(club.rank, "settings_edit") ? <NotYet title="Courts and prices: on the website for now" body="Hours, special days and recurring closures can be changed here (Hours & closures). Courts, prices and photos are changed on the website." /> : null}
      {manager ? (
        <>
          <SectionTitle>Setup</SectionTitle>
          {onb.isLoading ? <Loading label="Checking the setup" /> : onb.data?.kind === "ok" && onb.data.value.length ? (
            <>
              <Card><Text variant="strong" testID="setup-state">{STATE_WORDS[onb.data.value[0].state] ?? onb.data.value[0].state}</Text>
                <Text variant="caption">MatchSlot approves a club and makes it visible once every required item is in place. The phone never publishes.</Text></Card>
              {onb.data.value.some((r) => r.item === "owner" && !r.ok) ? <NotYet title="No owner yet" body={NO_OWNER_TEXT} /> : null}
              <Card style={{ padding: 0 }}>
                {onboardingLines(onb.data.value).map((l, i, a) => (
                  <Row key={l.key} last={i === a.length - 1} testID={`setup-${l.key}`}
                    label={`${l.ok ? "✓" : l.required ? "✕" : "–"} ${l.label}${l.required ? "" : " (recommended)"}`}
                    detail={[l.detail, !l.ok ? (l.where === "phone" ? "change it in Hours & closures" : "change it on the website") : null].filter(Boolean).join(" · ") || undefined}
                    onPress={l.where === "phone" && !l.ok ? () => router.push("/desk/hours") : undefined} />
                ))}
              </Card>
            </>
          ) : <Text variant="secondary">{onb.data?.kind === "unavailable" ? "The setup checklist isn't available on this server yet." : "Couldn't read the setup checklist. Pull down to try again."}</Text>}
        </>
      ) : null}
      <SectionTitle>Booking rules</SectionTitle>
      <Card style={{ padding: 0 }}>
        <Row label="Hours & closures" detail={offers(club.rank, "settings_edit") ? "Weekly hours, special days, recurring closures: view and change" : "Weekly hours, special days, recurring closures"} onPress={() => router.push("/desk/hours")} />
        <Row label="Time grid" detail={`${c.slot_minutes} minutes`} />
        <Row label="Booking length" detail={`${c.min_booking_minutes}–${c.max_booking_minutes} minutes`} />
        <Row label="Players can cancel" detail={`up to ${c.cancel_cutoff_hours} hours before`} />
        <Row label="Payment" detail={c.payment_mode === "at_desk" ? "Players pay at the club" : c.payment_mode === "fee_online" ? "Court at the club, booking fee in the app" : String(c.payment_mode)} last />
      </Card>
      <SectionTitle>{`Courts (${courts.length})`}</SectionTitle>
      <Card style={{ padding: 0 }}>
        {courts.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary">No courts yet. Add them on the website.</Text></View> :
          courts.map((k, i) => <Row key={k.id} label={k.name} detail={sportName(k.sport)} last={i === courts.length - 1} />)}
      </Card>
    </ScrollView>
  );
}

export default requireClub(Settings);

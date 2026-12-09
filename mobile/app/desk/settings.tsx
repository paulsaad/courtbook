import { ScrollView, View } from "react-native";
import { requireClub } from "../../components/desk/RequireClub";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { Card, NotYet, Row, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { useSportName } from "../../lib/sportNames";
import { space } from "../../lib/theme";

/**
 * Club settings on the phone: everything readable by every rank; edits stay on the website until Main's C1 moves
 * courts and prices behind database functions (D6). The phone never writes these tables directly.
 */
function Settings() {
  const d = useDesk();
  const club = d.club!;
  const sportName = useSportName();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  if (info.isLoading) return <Loading />;
  if (info.data?.kind !== "ok") return <View style={{ padding: space.lg }}><Text>Couldn't read the club.</Text></View>;
  const { club: c, courts } = info.data.value;
  const h = (t: string) => t.slice(0, 5);
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-settings">
      {d.useSample ? <SampleBanner /> : null}
      {offers(club.rank, "settings_edit") ? <NotYet title="Edit on the website for now" body="Changing courts, hours and prices from the phone arrives with Main's club roles step C1 (every change through a checked database function)." /> : null}
      <SectionTitle>Booking rules</SectionTitle>
      <Card style={{ padding: 0 }}>
        <Row label="Opening hours" detail={`${h(c.open_time)}–${h(c.close_time) === "00:00" || h(c.close_time) === "23:59" ? "midnight" : h(c.close_time)}`} />
        <Row label="Time grid" detail={`${c.slot_minutes} minutes`} />
        <Row label="Booking length" detail={`${c.min_booking_minutes}–${c.max_booking_minutes} minutes`} />
        <Row label="Players can cancel" detail={`up to ${c.cancel_cutoff_hours} hours before`} />
        <Row label="Payment" detail={c.payment_mode === "at_desk" ? "Paid at the club" : c.payment_mode === "fee_online" ? "Court at the club, booking fee in the app" : String(c.payment_mode)} last />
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

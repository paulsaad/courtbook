import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { Text } from "../../../components/Text";
import { Card, Row, SampleBanner, SectionTitle } from "../../../components/desk/ui";
import { useDesk } from "../../../lib/desk/context";
import { offers, RANK_LABEL } from "../../../lib/desk/access";
import { space } from "../../../lib/theme";

/** Less frequent work, offered by rank (the server decides again on every action). */
export default function More() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const r = club.rank;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: space.xxxl }} testID="desk-more">
      {d.useSample ? <SampleBanner /> : null}
      <View style={{ padding: space.lg, gap: space.xs }}>
        <Text variant="heading" numberOfLines={2}>{club.name}</Text>
        <Text variant="secondary">You are {RANK_LABEL[r].toLowerCase()} here.</Text>
        <SectionTitle>Desk</SectionTitle>
        <Card style={{ padding: 0 }}>
          {offers(r, "money_record") ? <Row icon="check" label="Today's money" detail="Take payments, your cash drawer" onPress={() => router.push("/desk/money")} testID="more-money" /> : null}
          {offers(r, "close_court") ? <Row icon="alert" label="Close a court" detail="Maintenance, weather, an event" onPress={() => router.push("/desk/close")} /> : null}
          <Row icon="calendar" label="Calendar" onPress={() => router.push("/desk/calendar")} last />
        </Card>
        {offers(r, "reports") ? (
          <>
            <SectionTitle>Reports</SectionTitle>
            <Card style={{ padding: 0 }}>
              <Row icon="info" label="Reports" detail="Court use, busiest hours, money by day" onPress={() => router.push("/desk/reports")} testID="more-reports" last />
            </Card>
          </>
        ) : null}
        <SectionTitle>Club</SectionTitle>
        <Card style={{ padding: 0 }}>
          <Row icon="court" label="Daily close by staff" detail={offers(r, "money_reports") ? "Who took what, per day; checked against the club report" : "Your own close for today"} onPress={() => router.push("/desk/staff-close")} />
          <Row icon="court" label="Hours & closures" detail={offers(r, "settings_edit") ? "Weekly hours, special days, recurring closures" : "Opening hours and closures (view only)"} onPress={() => router.push("/desk/hours")} />
          <Row icon="court" label="Club settings" detail={offers(r, "settings_edit") ? "Courts and prices (on the website for now)" : "Courts and prices (view only)"} onPress={() => router.push("/desk/settings")} />
          {offers(r, "team") ? <Row icon="players" label="Team" detail={r === "owner" ? "Members, responsibilities, invitations" : "Receptionists and invitations"} onPress={() => router.push("/desk/team")} testID="more-team" /> : null}
          {(d.memberships?.length ?? 0) > 1 ? <Row icon="compass" label="Switch club" onPress={() => { d.selectClub(null); router.replace("/desk"); }} /> : null}
          <Row icon="person" label="Back to player mode" onPress={() => router.replace("/(tabs)/profile")} last />
        </Card>
      </View>
    </ScrollView>
  );
}

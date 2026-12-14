import { type ReactNode } from "react";
import { initials } from "../../lib/profile";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { usePullRefresh } from "../../lib/pullRefresh";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Text } from "../../components/Text";
import { Icon } from "../../components/Icon";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { useSession } from "../../lib/session";
import { nameOf, useSports } from "../../lib/sports";
import { OFFLINE_BODY, coachesAt, priceLine, sportsLine, useCoaches, type CoachRow } from "../../lib/coaches";
import { color, font, radius, space, TOUCH, elevation } from "../../lib/theme";
import { APP_NAME } from "../../lib/brand";

/**
 * Coaches (M4): every coach a club has approved, with sports, club and hourly price, as on the website's /coaches.
 * `?club=<id>` (from a club's Info tab) shows only that club's coaches. A row opens the coach.
 */
export default function Coaches() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const { club } = useLocalSearchParams<{ club?: string }>();
  const q = useCoaches({ signedIn });
  const pull = usePullRefresh(() => q.refetch());
  const sports = useSports();
  const rows = coachesAt(q.data, club);
  const clubName = club ? rows[0]?.club_name : undefined;
  const page = (body: ReactNode) => (
    <View style={styles.page}>
      <Stack.Screen options={{ title: clubName ? `Coaches at ${clubName}` : "Coaches" }} />
      {body}
    </View>
  );

  if (session.status === "signed-out") return page(<SignInPrompt title="Find a coach" body="Coaches and their prices are shown to signed-in players." />);
  // Offline before the first answer: React Query pauses the read (fetchStatus "paused") and resumes it on reconnect;
  // without this the screen would show the spinner indefinitely (#141 review).
  if (q.isPending && q.fetchStatus === "paused") return page(<Empty title="You're offline" body={OFFLINE_BODY} />);
  if (q.isPending) return page(<Loading label="Loading coaches" />);
  if (q.isError && !q.data) return page(<ErrorState error={q.error} onRetry={() => void q.refetch()} />);
  return page(
    <FlatList
      data={rows}
      keyExtractor={(c) => `${c.coach_id}-${c.club_id}`}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      ListEmptyComponent={<Empty title="No coaches listed yet" body={club ? `This club has no coaches listed in ${APP_NAME} yet.` : `Clubs list their coaches here as they join ${APP_NAME}.`} />}
      renderItem={({ item }) => <CoachListRow c={item} sportsText={sportsLine(item.sports, (s) => nameOf(s, sports))} />}
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
      testID="coaches-list"
    />,
  );
}

export function CoachListRow({ c, sportsText }: { c: CoachRow; sportsText: string }) {
  const name = c.name ?? "Coach";
  const place = [c.club_name, c.town].filter(Boolean).join(" · ");
  const price = priceLine(c.price_usd);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${sportsText}, ${place}, ${price.replace("/h", " an hour")}`}
               accessibilityHint="Opens the coach"
               onPress={() => router.push({ pathname: "/coaches/[id]", params: { id: c.coach_id, club: c.club_id } })}
               style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} testID={`coach-${c.coach_id}-${c.club_id}`}>
      <View style={styles.avatar}><Text style={styles.initial}>{initials(name)}</Text></View>
      <View style={styles.middle}>
        <Text style={styles.name}>{name}</Text>
        {sportsText ? <Text variant="secondary">{sportsText}</Text> : null}
        <Text variant="caption">{place}</Text>
      </View>
      <Text style={styles.price}>{price}</Text>
      <Icon name="chevronRight" size={20} color={color.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  list: { padding: space.lg, paddingBottom: 48, flexGrow: 1 },
  sep: { height: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: color.cedarSoft },
  initial: { fontFamily: font.semibold, fontSize: 17, color: color.cedarDeep },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
  price: { fontFamily: font.semibold, fontSize: 15, color: color.ink },
});

import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Text } from "./Text";
import { Button } from "./Button";
import { FavouriteHeart } from "./FavouriteHeart";
import { ClubLogo } from "./ClubLogo";
import { useClubLogos } from "../lib/clubInfo";
import { tr } from "../lib/i18n";
import { favouritesShown, useFavourites, useFavouriteClubRows } from "../lib/favourites";
import { useDismissQuestion, usePlayingPrefs } from "../lib/playing";
import { color, font, radius, space, elevation } from "../lib/theme";

/**
 * Home, signed in (0087/0088):
 *  - "Where do you usually play?" — optional, asked once per account (answering or "Not now" both count), on any device;
 *  - "Your clubs" — every favourite, whatever the region, one tap to the club. Before the database has these, nothing
 *    is drawn.
 */
export function AreasQuestionCard({ userId }: { userId: string }) {
  const prefs = usePlayingPrefs(userId);
  const dismiss = useDismissQuestion(userId);
  if (!prefs.data || prefs.data.asked) return null;
  return (
    <View style={styles.card} testID="areas-question">
      <Text variant="heading" accessibilityRole="header">Where do you usually play?</Text>
      <Text variant="secondary">Save the areas and towns you play in, such as Beirut in the week and Batroun at the weekend, and they&apos;re one tap away on every device.</Text>
      <View style={styles.row}>
        <View style={{ flex: 1 }}><Button label="Choose my areas" onPress={() => router.push("/areas")} testID="areas-question-choose" /></View>
        <View style={{ flex: 1 }}><Button label="Not now" variant="secondary" disabled={dismiss.isPending} onPress={() => dismiss.mutate()} testID="areas-question-dismiss" /></View>
      </View>
      {dismiss.isError ? <Text accessibilityRole="alert" style={styles.error} testID="areas-question-error">Couldn&apos;t save that. Try again.</Text> : null}
    </View>
  );
}

export function YourClubsRow({ userId }: { userId: string }) {
  const fav = useFavourites(userId);
  const shown = favouritesShown(fav);
  const rows = useFavouriteClubRows(userId, shown);
  const ids = fav.data ?? [];
  // the row follows the hearts: a club added elsewhere is fetched again; a removed one disappears at once
  // keyed by WHICH clubs are missing, so a club added after an earlier refetch (which may have answered before the save
  // was committed) triggers another one
  const missing = ids.filter((id) => !rows.data?.some((r) => r.club_id === id)).join(",");
  useEffect(() => { if (shown && missing && !rows.isFetching) void rows.refetch(); }, [shown, missing]); // eslint-disable-line react-hooks/exhaustive-deps
  const clubs = (rows.data ?? []).filter((r) => ids.includes(r.club_id));
  const logos = useClubLogos(shown ? clubs.map((c) => c.club_id) : []);   // the clubs' own logos when they have one (initials otherwise)
  if (!shown || clubs.length === 0) return null;
  // Paul 26 Dec: the favourites as compact rows near the top of Home (was a sideways row at the bottom); the registered
  // club name as written, a known town in Arabic
  const shownClubs = clubs;
  return (
    <View style={styles.section} testID="your-clubs">
      <View style={styles.head}>
        <View style={styles.headMark}><View style={styles.redMark} /><Text variant="heading" accessibilityRole="header">Your clubs</Text></View>
      </View>
      <View style={styles.list}>
        {shownClubs.map((c, i) => (
          <View key={c.club_id} style={[styles.club, i > 0 && styles.divider]}>
            <ClubLogo name={c.name} uri={logos.data?.get(c.club_id) ?? null} size={36} />
            <Pressable accessibilityRole="button" accessibilityLabel={[c.name, c.town ? tr(c.town) : null].filter(Boolean).join(", ")} style={{ flex: 1, minHeight: 48, justifyContent: "center" }}
              onPress={() => router.push({ pathname: "/club/[id]", params: { id: c.club_id, name: c.name } })}>
              <Text style={styles.clubName} numberOfLines={1} noTranslate>{c.name}</Text>
              {c.town ? <Text variant="secondary" numberOfLines={1} noTranslate>{tr(c.town)}</Text> : null}
            </Pressable>
            <FavouriteHeart clubId={c.club_id} clubName={c.name} userId={userId} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md, padding: space.lg, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  row: { flexDirection: "row", gap: space.md },
  section: { gap: space.md },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headMark: { flexDirection: "row", alignItems: "center", gap: space.sm, flexShrink: 1 },
  redMark: { width: 4, height: 18, borderRadius: 2, backgroundColor: color.red },
  link: { fontFamily: font.semibold, fontSize: 15, color: color.cedar },
  list: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: "hidden", ...elevation.card },
  club: { flexDirection: "row", alignItems: "center", gap: space.md, paddingLeft: space.lg, paddingVertical: space.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  clubName: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
  error: { color: color.danger },
});

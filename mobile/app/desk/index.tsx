import { useEffect } from "react";
import { ScrollView, View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Loading } from "../../components/StateView";
import { Card, NotYet, Row, SampleBanner } from "../../components/desk/ui";
import { useDesk } from "../../lib/desk/context";
import { RANK_LABEL } from "../../lib/desk/access";
import { sampleText } from "../../lib/desk/sampleBundle";
import { space } from "../../lib/theme";
import { useClubLogos } from "../../lib/clubInfo";
import { ClubLogo } from "../../components/ClubLogo";

/**
 * Entry to club mode: which clubs this account works at, from the server, read now. One club opens directly; several
 * are listed with the rank at each; none (an ordinary player) says so and offers nothing private.
 */
export default function DeskEntry() {
  const d = useDesk();
  const router = useRouter();
  // 16 Dec: "Set up your club" on an approved application opens THAT club (by slug or id), also for an owner of several clubs. Only a
  // club in the memberships the server just returned is selected; anything else falls back to the list below.
  const { club: wanted } = useLocalSearchParams<{ club?: string }>();
  const target = wanted && d.membershipsState === "ok" ? d.memberships?.find((m) => m.club_id === wanted || m.slug === wanted) ?? null : null;
  useEffect(() => {
    if (target) { d.selectClub(target.club_id); router.replace("/desk/overview"); }
  }, [target?.club_id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const logos = useClubLogos(d.useSample ? [] : (d.memberships ?? []).map((m) => m.club_id));   // WS3: the clubs' logos (sample clubs: none)
  if (d.account === null && !d.useSample) {
    return <View style={{ padding: space.lg, gap: space.md }}><Text variant="heading">Sign in first</Text><Text variant="secondary">The club workspace is for club staff, after signing in.</Text></View>;
  }
  if (d.membershipsState === "loading" || target) return <Loading label="Checking your clubs" />;
  if (d.club && (d.memberships?.length ?? 0) === 1) return <Redirect href="/desk/overview" />;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: space.xxxl }}>
      {d.useSample ? <SampleBanner /> : null}
      <View style={{ padding: space.lg, gap: space.md }}>
        {d.membershipsState === "unavailable" ? (
          <NotYet title="Club workspace not available yet" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." />
        ) : d.membershipsState === "error" ? (
          <NotYet title="Couldn't check your clubs" body="Check the connection and try again. Nothing is shown until the server confirms your access." />
        ) : (d.memberships?.length ?? 0) === 0 ? (
          <Card><Text variant="strong">You don't work at a club on MatchSlot</Text><Text variant="secondary">Club staff are added by their club. Your player account is unchanged.</Text></Card>
        ) : (
          <>
            <Text variant="heading" accessibilityRole="header">Choose a club</Text>
            <Card style={{ padding: 0 }}>
              {d.memberships!.map((m, i) => (
                <Row key={m.club_id} label={m.name} detail={RANK_LABEL[m.rank]} leading={<ClubLogo name={m.name} uri={logos.data?.get(m.club_id)} size={36} />} testID={`club-${m.slug}`} last={i === d.memberships!.length - 1}
                  onPress={() => { d.selectClub(m.club_id); router.push("/desk/overview"); }} />
              ))}
            </Card>
          </>
        )}
        {d.membershipsState === "ok" ? <Button variant="secondary" label="I have an invitation from a club" onPress={() => router.push("/desk/join")} testID="open-join" /> : null}
        {d.sampleAvailable && sampleText ? (
          <Button variant="secondary" label={d.useSample ? sampleText.leave : sampleText.open} onPress={() => d.setUseSample(!d.useSample)} testID="toggle-sample" />
        ) : null}
        <Button variant="quiet" label="Back to player mode" onPress={() => router.replace("/(tabs)/profile")} />
      </View>
    </ScrollView>
  );
}

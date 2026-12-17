import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { SignInPrompt } from "../../components/SignInPrompt";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { useSession } from "../../lib/session";
import { decisionTarget, STATUS_TEXT, useMyApplications } from "../../lib/clubApplications";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/** The account's club applications and their status (16 Dec). Approved ones lead to club setup in club mode. */
export default function ClubApplications() {
  const session = useSession();
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const apps = useMyApplications(userId);
  // 17 Dec (acceptance): from a Bell notice about a decision (?decided=<the notice's time>), open THAT application, or
  // the club's workspace once approved; the list is shown when nothing matches
  const { decided } = useLocalSearchParams<{ decided?: string }>();
  const target = apps.data?.kind === "ok" ? decisionTarget(apps.data.value, decided) : null;
  useEffect(() => {
    if (!target) return;
    if (target.kind === "workspace") router.replace({ pathname: "/desk", params: { club: target.club } });
    else router.replace(`/club-applications/${target.id}`);
  }, [target?.kind, target?.kind === "workspace" ? target.club : target?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (session.status === "loading") return <Loading label="Checking sign-in" />;
  if (!userId) return <SignInPrompt title="Your club applications" body="Sign in to see your applications." />;
  if (apps.isPending || target) return <Loading label="Loading your applications" />;
  if (apps.isError && !apps.data) return <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />;
  if (apps.data?.kind === "unavailable") return <Empty title="Not available yet" body="Club registration isn't available on this server yet." />;
  const list = apps.data?.kind === "ok" ? apps.data.value : [];
  return (
    <ScrollView contentContainerStyle={s.content} testID="club-applications">
      {list.length === 0 ? <Text style={s.muted}>No applications yet.</Text> : list.map((a) => (
        <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`${a.club_name ?? "Unnamed club"}, ${STATUS_TEXT[a.status].label}`}
          onPress={() => router.push(`/club-applications/${a.id}`)} style={s.row} testID={`app-row-${a.id}`}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="strong">{a.club_name ?? "Unnamed club"}</Text>
            <Text variant="caption">{STATUS_TEXT[a.status].label}</Text>
          </View>
          <Icon name="chevronRight" color={color.muted} />
        </Pressable>
      ))}
      <Button label={list.length ? "Register another club" : "Register a club"} variant="secondary" onPress={() => router.push("/register-club")} testID="apps-new" />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { padding: space.xl, gap: space.md },
  muted: { fontFamily: font.regular, color: color.muted },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 12, padding: space.lg, borderRadius: radius.card, backgroundColor: color.card },
});

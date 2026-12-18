import { RefreshControl, ScrollView } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { hhmm } from "@shared/time";
import { usePullRefresh } from "../lib/pullRefresh";
import { Text } from "../components/Text";
import { Card, SectionTitle } from "../components/desk/ui";
import { Loading } from "../components/StateView";
import { SignInPrompt } from "../components/SignInPrompt";
import { TZ } from "../components/coach/LessonRow";
import { useSession } from "../lib/session";
import { useSportName } from "../lib/sportNames";
import { readMyLessons, usd } from "../lib/coach/contract";
import { color, space } from "../lib/theme";

/** A player's coaching lessons: when, where, with whom, and what they still owe the coach (their own figures only). */
export default function MyLessons() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const sport = useSportName();
  const q = useQuery({ queryKey: ["my-lessons", signedIn ? session.session.user.id : ""], enabled: signedIn, staleTime: 0,
    queryFn: async () => { const r = await readMyLessons(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const pull = usePullRefresh(() => q.refetch());
  if (!signedIn) return <><Stack.Screen options={{ title: "My lessons" }} /><SignInPrompt title="Sign in to see your lessons" body="Lessons your coach adds for you appear here." /></>;
  const now = Date.now();
  const all = (q.data ?? []).slice().sort((a, b) => a.start.localeCompare(b.start));
  const ahead = all.filter((l) => new Date(l.start).getTime() + l.minutes * 60_000 > now);
  const before = all.filter((l) => !ahead.includes(l)).reverse();
  const row = (l: (typeof all)[number]) => (
    <Card key={l.id}>
      <Text variant="label">{new Date(l.start).toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })} · {hhmm(l.start, TZ)}</Text>
      <Text>{sport(l.sport)} · {l.kind === "group" ? "Group lesson" : "Lesson"} with <Text style={{ color: color.cedar }} onPress={() => router.push({ pathname: "/coaches/[id]", params: { id: l.coach_id } })}>{l.coach_name}</Text></Text>
      {l.place ? <Text variant="secondary">{l.place}</Text> : null}
      {l.status === "cancelled" ? <Text style={{ color: color.danger }}>Cancelled by the coach</Text>
        : <Text variant="caption">{usd(l.price_cents)}{l.paid_cents >= l.price_cents ? " · paid" : l.paid_cents ? ` · ${usd(l.paid_cents)} paid` : " · to pay the coach"}</Text>}
    </Card>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="my-lessons"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      <Stack.Screen options={{ title: "My lessons" }} />
      {q.isPending ? <Loading label="Loading your lessons" /> : q.isError ? <Card><Text>Couldn&apos;t load your lessons. Pull to try again.</Text></Card> : <>
        <SectionTitle>Upcoming</SectionTitle>
        {ahead.length ? ahead.map(row) : <Card><Text variant="secondary" testID="my-lessons-none">No lessons ahead. Find a coach in Coaches.</Text></Card>}
        {before.length ? <><SectionTitle>Past</SectionTitle>{before.slice(0, 30).map(row)}</> : null}
      </>}
    </ScrollView>
  );
}

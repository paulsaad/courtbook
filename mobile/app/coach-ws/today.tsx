import { DISPLAY_LOCALE } from "../../lib/i18n";
import { RefreshControl, ScrollView, View } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { shiftDate} from "@shared/time";
import { usePullRefresh } from "../../lib/pullRefresh";
import { useToday } from "../../lib/days";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Loading } from "../../components/StateView";
import { Card, SectionTitle } from "../../components/desk/ui";
import { LessonRow, TZ, offline, Offline } from "../../components/coach/LessonRow";
import { owed, readLessons, usd, type Lesson } from "../../lib/coach/contract";
import { space } from "../../lib/theme";
import { useLessonRequests } from "../../lib/coach/requests";
import { CoachRequests } from "../../components/coach/RequestRows";
import { useSportName } from "../../lib/sportNames";

export const lessonsKey = (from: string, to: string) => ["coach-lessons", from, to] as const;
export function useLessons(from: string, to: string) {
  return useQuery({ queryKey: lessonsKey(from, to), staleTime: 0, queryFn: async () => { const r = await readLessons(from, to); if (!r.ok) throw new Error(r.text); return r.value; } });
}
const byStart = (a: Lesson, b: Lesson) => a.start.localeCompare(b.start);

/** Today: the day's lessons in order, what is still unpaid, and the next week at a glance. */
export default function Today() {
  const today = useToday(TZ);
  const q = useLessons(today, shiftDate(today, 7));
  const requests = useLessonRequests(true);
  const sportName = useSportName();
  const pull = usePullRefresh(() => Promise.all([q.refetch(), requests.refetch()]));
  const all = (q.data ?? []).slice().sort(byStart);
  const day = all.filter((l) => new Date(l.start).toLocaleDateString("en-CA", { timeZone: TZ }) === today);
  const later = all.filter((l) => !day.includes(l) && l.status === "scheduled");
  const due = day.filter((l) => l.status === "scheduled").reduce((a, l) => a + l.participants.reduce((x, p) => x + owed(p), 0), 0);
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="coach-today"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      <Stack.Screen options={{ title: "Today" }} />
      <CoachRequests data={requests.data} sportName={sportName} />
      <Button label="New lesson" onPress={() => router.push({ pathname: "/coach-lesson/edit", params: { date: today } })} testID="today-new-lesson" />
      {offline(q) ? <Offline what="Your lessons" /> : q.isPending ? <Loading label="Loading your lessons" /> : q.isError ? (
        <Card><Text>Couldn&apos;t load your lessons. Pull to try again.</Text></Card>
      ) : <>
        <SectionTitle>{new Date().toLocaleDateString(DISPLAY_LOCALE, { timeZone: TZ, weekday: "long", day: "numeric", month: "long" })}</SectionTitle>
        {day.length ? day.map((l) => <LessonRow key={l.id} l={l} />) : <Card><Text variant="secondary" testID="today-none">No lessons today.</Text></Card>}
        {due ? <Text variant="caption" testID="today-due">Still unpaid today: {usd(due)}</Text> : null}
        <SectionTitle>Next 7 days</SectionTitle>
        {later.length ? later.map((l) => <LessonRow key={l.id} l={l} showDate />) : <Card><Text variant="secondary">Nothing scheduled yet.</Text></Card>}
      </>}
      <View style={{ height: space.lg }} />
    </ScrollView>
  );
}

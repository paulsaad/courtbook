import { DISPLAY_LOCALE } from "../../lib/i18n";
import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { router, Stack } from "expo-router";
import { shiftDate, weekStart } from "@shared/time";
import { usePullRefresh } from "../../lib/pullRefresh";
import { useToday } from "../../lib/days";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, SectionTitle } from "../../components/desk/ui";
import { LessonRow, TZ, offline, Offline } from "../../components/coach/LessonRow";
import { useLessons } from "./today";
import { space } from "../../lib/theme";

const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Week by week: pick a day, see its lessons; a lesson count under each day; add a lesson on the chosen day. */
export default function Calendar() {
  const today = useToday(TZ);
  const [monday, setMonday] = useState(weekStart(today));
  const [day, setDay] = useState(today);
  const q = useLessons(monday, shiftDate(monday, 7));
  const pull = usePullRefresh(() => q.refetch());
  const on = (d: string) => (q.data ?? []).filter((l) => new Date(l.start).toLocaleDateString("en-CA", { timeZone: TZ }) === d).sort((a, b) => a.start.localeCompare(b.start));
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(monday, i));
  const move = (w: number) => { const m = shiftDate(monday, 7 * w); setMonday(m); setDay(m); };
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="coach-calendar"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      <Stack.Screen options={{ title: "Calendar" }} />
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Chip label="‹ Previous" onPress={() => move(-1)} testID="cal-prev" />
        <Text variant="label">Week of {new Date(`${monday}T12:00:00Z`).toLocaleDateString(DISPLAY_LOCALE, { day: "numeric", month: "short" })}</Text>
        <Chip label="Next ›" onPress={() => move(1)} testID="cal-next" />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
        {days.map((d, i) => {
          const n = on(d).filter((l) => l.status === "scheduled").length;
          return <Chip key={d} role="radio" selected={d === day} onPress={() => setDay(d)} testID={`cal-day-${d}`}
            label={`${d === today ? "Today" : WD[i]} ${Number(d.slice(8))}${n ? ` · ${n}` : ""}`} />;
        })}
      </View>
      <SectionTitle>{new Date(`${day}T12:00:00Z`).toLocaleDateString(DISPLAY_LOCALE, { weekday: "long", day: "numeric", month: "long" })}</SectionTitle>
      {offline(q) ? <Offline what="Your lessons" /> : q.isPending ? <Loading label="Loading the week" /> : q.isError ? <Card><Text>Couldn&apos;t load this week. Pull to try again.</Text></Card>
        : on(day).length ? on(day).map((l) => <LessonRow key={l.id} l={l} />) : <Card><Text variant="secondary" testID="cal-empty">No lessons this day.</Text></Card>}
      {day >= today ? <Button variant="secondary" label="Add a lesson this day" onPress={() => router.push({ pathname: "/coach-lesson/edit", params: { date: day } })} testID="cal-add" /> : null}
    </ScrollView>
  );
}

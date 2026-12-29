import { tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { Stack } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { shiftDate, weekStart } from "@shared/time";
import { usePullRefresh } from "../../lib/pullRefresh";
import { useToday } from "../../lib/days";
import { Text } from "../../components/Text";
import { Chip } from "../../components/Chip";
import { Field } from "../../components/desk/form";
import { Card, SectionTitle } from "../../components/desk/ui";
import { Loading } from "../../components/StateView";
import { LessonRow, TZ, offline, Offline } from "../../components/coach/LessonRow";
import { owed, readRevenue, usd } from "../../lib/coach/contract";
import { useLessons } from "./today";
import { color, space } from "../../lib/theme";

type Period = "day" | "week" | "month" | "custom";
/** Money: the server's totals for a period (earned, paid, still owed), by day, and the lessons with something unpaid. */
export default function Money() {
  const today = useToday(TZ);
  const [period, setPeriod] = useState<Period>("week");
  const [custom, setCustom] = useState({ from: shiftDate(today, -30), to: today });
  const range = period === "day" ? { from: today, to: shiftDate(today, 1) } : period === "week" ? { from: weekStart(today), to: shiftDate(weekStart(today), 7) }
    : period === "month" ? { from: `${today.slice(0, 7)}-01`, to: shiftDate(today, 1) } : { from: custom.from, to: shiftDate(custom.to, 1) };
  const okRange = /^\d{4}-\d{2}-\d{2}$/.test(range.from) && /^\d{4}-\d{2}-\d{2}$/.test(range.to) && range.from < range.to;
  const rev = useQuery({ queryKey: ["coach-revenue", range.from, range.to], enabled: okRange, staleTime: 0, queryFn: async () => { const r = await readRevenue(range.from, range.to); if (!r.ok) throw new Error(r.text); return r.value; } });
  const pull = usePullRefresh(() => Promise.all([rev.refetch(), lessons.refetch()]));
  const lessons = useLessons(range.from, range.to);
  const unpaid = (lessons.data ?? []).filter((l) => l.status === "scheduled" && l.participants.some((p) => owed(p) > 0)).sort((a, b) => a.start.localeCompare(b.start));
  const max = Math.max(1, ...(rev.data?.by_day ?? []).map((d) => d.earned_cents));
  return (
    <KeyboardAware>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="coach-money"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      <Stack.Screen options={{ title: "Money" }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {(["day", "week", "month", "custom"] as Period[]).map((p) => <Chip key={p} role="radio" label={p === "day" ? "Today" : p === "week" ? "This week" : p === "month" ? "This month" : "Dates"} selected={period === p} onPress={() => setPeriod(p)} testID={`money-${p}`} />)}
      </View>
      {period === "custom" ? <View style={{ flexDirection: "row", gap: space.sm }}>
        <View style={{ flex: 1 }}><Field label="From" value={custom.from} onChangeText={(t) => setCustom({ ...custom, from: t })} maxLength={10} testID="money-from" /></View>
        <View style={{ flex: 1 }}><Field label="To" value={custom.to} onChangeText={(t) => setCustom({ ...custom, to: t })} maxLength={10} testID="money-to" /></View>
      </View> : null}
      {!okRange ? <Text style={{ color: color.danger }}>Check the dates (YYYY-MM-DD, from before to).</Text>
        : offline(rev) ? <Offline what="Your totals" /> : rev.isPending ? <Loading label="Adding it up" /> : rev.isError ? <Card><Text>Couldn&apos;t load the totals. Pull to try again.</Text></Card> : (
          <Card>
            <Text variant="label" testID="money-earned">Earned {usd(rev.data.earned_cents)}</Text>
            {/* s12: collected = every payment on this period's lessons, including lessons cancelled since */}
            <Text testID="money-paid" style={{ color: color.cedarDeep }}>Collected {usd(rev.data.paid_cents)}</Text>
            {rev.data.collected_cancelled_cents ? <Text variant="caption" testID="money-collected-cancelled">{`Includes ${usd(rev.data.collected_cancelled_cents)} from cancelled lessons or removed players`}</Text> : null}
            <Text testID="money-unpaid" style={{ color: rev.data.unpaid_cents ? color.danger : color.ink }}>{!rev.data.unpaid_count ? `Still owed ${usd(rev.data.unpaid_cents)}` : rev.data.unpaid_count === 1 ? `Still owed ${usd(rev.data.unpaid_cents)} · 1 payment` : `Still owed ${usd(rev.data.unpaid_cents)} · ${rev.data.unpaid_count} payments`}</Text>
            <Text variant="caption">{rev.data.lessons} lesson{rev.data.lessons === 1 ? "" : "s"}, cancelled lessons not counted. Figures from MatchSlot&apos;s records of what you entered.</Text>
            {rev.data.by_day.length > 1 ? (
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3, height: 90, marginTop: space.sm }} accessibilityLabel={tr("Earned by day")} testID="money-chart">
                {rev.data.by_day.map((d) => (
                  <View key={d.day} style={{ flex: 1, height: `${Math.max(3, (d.earned_cents / max) * 100)}%`, backgroundColor: color.line, justifyContent: "flex-end" }}>
                    <View style={{ height: `${d.earned_cents ? (d.paid_cents / d.earned_cents) * 100 : 0}%`, backgroundColor: color.cedar }} />
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
        )}
      <SectionTitle>{`Unpaid in this period (${unpaid.length})`}</SectionTitle>
      {lessons.isPending ? <Loading label="Loading lessons" /> : unpaid.length ? unpaid.map((l) => <LessonRow key={l.id} l={l} showDate />)
        : <Card><Text variant="secondary" testID="money-none-unpaid">Nothing unpaid in this period.</Text></Card>}
      <Text variant="caption">Record or correct a payment from the lesson. MatchSlot takes no payments and charges nothing.</Text>
    </ScrollView>
    </KeyboardAware>
  );
}

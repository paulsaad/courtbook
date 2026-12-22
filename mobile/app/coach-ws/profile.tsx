import { offline, Offline } from "../../components/coach/LessonRow";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { shiftDate} from "@shared/time";
import { useToday } from "../../lib/days";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Field, Group, Outcome, TimeField } from "../../components/desk/form";
import { Card, Row, SectionTitle } from "../../components/desk/ui";
import { Loading } from "../../components/StateView";
import { TZ } from "../../components/coach/LessonRow";
import { useSession } from "../../lib/session";
import { clearDay, hoursProblem, readDaysOff, readHours, readMyCoach, saveHours, setDayOff, setListed, type Done, type HourRule } from "../../lib/coach/contract";
import { coachKey } from "./_layout";
import { space } from "../../lib/theme";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** The coach's own settings: listed or paused, weekly hours, days off, the public profile, and the details MatchSlot approved. */
export default function CoachProfile() {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.session.user.id : "";
  const qc = useQueryClient();
  const me = useQuery({ queryKey: coachKey(uid), queryFn: async () => { const r = await readMyCoach(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const coachId = me.data?.coach_id ?? null;
  const hours = useQuery({ queryKey: ["coach-hours", coachId], enabled: !!coachId, queryFn: async () => { const r = await readHours(coachId!); if (!r.ok) throw new Error(r.text); return r.value; } });
  // 18 Dec (WS1): several periods per weekday (0159 set_coach_hours takes any number; overlaps refused)
  const [week, setWeek] = useState<HourRule[][] | null>(null);
  const [out, setOut] = useState<Record<string, Done | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const today = useToday(TZ);
  const [off, setOff] = useState({ date: shiftDate(today, 1) });
  const offs = useQuery({ queryKey: ["coach-days-off", coachId, today], enabled: !!coachId, queryFn: async () => { const r = await readDaysOff(coachId!, today); if (!r.ok) throw new Error(r.text); return r.value; } });
  useEffect(() => { if (hours.data && !week) setWeek(DAYS.map((_, i) => hours.data!.filter((h) => h.weekday === i).sort((a, b) => a.start.localeCompare(b.start)))); }, [hours.data, week]);
  const setPeriod = (i: number, k: number, p: Partial<HourRule> | null) =>
    setWeek((wk) => wk && wk.map((day, j) => (j !== i ? day : p === null ? day.filter((_, n) => n !== k) : day.map((r, n) => (n === k ? { ...r, ...p } : r)))));
  const addPeriod = (i: number) => setWeek((wk) => wk && wk.map((day, j) => {
    if (j !== i) return day;
    const last = day[day.length - 1];
    const start = last ? (last.end < "21:00" ? last.end : "21:00") : "16:00";
    const end = start >= "21:00" ? "22:00" : last ? "22:00" : "21:00";
    return [...day, { weekday: i, start, end }];
  }));
  const run = async (part: string, f: () => Promise<Done>) => { if (busy) return; setBusy(part); try { const r = await f(); setOut((o) => ({ ...o, [part]: r })); return r; } finally { setBusy(null); } };
  if (offline(me)) return <View style={{ padding: space.lg }}><Offline what="Your profile will" /></View>;
  if (me.isPending) return <Loading label="Loading" />;
  if (me.isError) return <View style={{ padding: space.lg, gap: space.md }}><Text>{me.error.message}</Text><Button variant="secondary" label="Try again" onPress={() => void me.refetch()} /></View>;
  const c = me.data;
  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="coach-profile">
      <Stack.Screen options={{ title: "Profile" }} />
      {c ? (
        <Card>
          <Text variant="label" testID="coach-listed-state">{c.status === "paused" || !c.listed ? "Paused: players don't see you" : "Listed: players can find you"}</Text>
          <Button variant="secondary" label={c.listed ? "Pause my listing" : "List me again"} busy={busy === "listed"}
            onPress={() => void run("listed", () => setListed(c.coach_id, !c.listed)).then((r) => { if (r?.ok) void qc.invalidateQueries({ queryKey: coachKey(uid) }); })} testID="coach-listed-toggle" />
          <Outcome done={out.listed ?? null} />
        </Card>
      ) : null}
      <Card>
        {c ? <Row label="See my public profile" detail="As players see it" onPress={() => router.push({ pathname: "/coaches/[id]", params: { id: c.coach_id } })} /> : null}
        <Row label="Edit my details" detail="Description, lesson types and prices, qualifications, contact" onPress={() => router.push("/register-coach")} testID="coach-edit-details" last />
      </Card>

      <SectionTitle>Weekly hours</SectionTitle>
      <Group>
        {hours.isError && !week ? <Text testID="hours-error">{hours.error.message}</Text> : !week ? <Loading label="Loading hours" /> : DAYS.map((d, i) => (
          <View key={d} style={{ gap: space.xs }} testID={`hours-day-${i}`}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text variant="label">{d}</Text>
              <Chip label={week[i].length ? "Add a period" : "Working"} onPress={() => addPeriod(i)} testID={`hours-add-${i}`} />
            </View>
            {week[i].length ? week[i].map((r, k) => (
              <View key={k} style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-end" }} testID={`hours-period-${i}-${k}`}>
                <View style={{ flex: 1 }}><TimeField label="From" value={r.start} onChange={(v) => setPeriod(i, k, { start: v })} /></View>
                <View style={{ flex: 1 }}><TimeField label="To" value={r.end} onChange={(v) => setPeriod(i, k, { end: v })} /></View>
                <Button variant="secondary" label="Remove" onPress={() => setPeriod(i, k, null)} testID={`hours-remove-${i}-${k}`} />
              </View>
            )) : <Text variant="caption">Not working</Text>}
          </View>
        ))}
        <Outcome done={out.hours ?? null} testID="hours-outcome" />
        <Button label="Save weekly hours" busy={busy === "hours"} disabled={!week || (busy !== null && busy !== "hours")} testID="hours-save"
          onPress={() => {
            const rules = (week ?? []).flat();
            const bad = hoursProblem(rules);
            if (bad) { setOut((o) => ({ ...o, hours: { ok: false, code: "local", text: bad } })); return; }
            void run("hours", () => saveHours(rules)).then((r) => { if (r?.ok) void qc.invalidateQueries({ queryKey: ["coach-hours"] }); });
          }} />
        <Text variant="caption">Your usual hours, shown on your calendar. You can still add a lesson at another time.</Text>
      </Group>

      <SectionTitle>Day off</SectionTitle>
      <Group>
        <Field label="Date (YYYY-MM-DD)" value={off.date} onChangeText={(t) => setOff({ ...off, date: t })} maxLength={10} testID="off-date" />
        <Outcome done={out.off ?? null} testID="off-outcome" />
        <Button variant="secondary" label="Add day off" busy={busy === "off"} disabled={busy !== null && busy !== "off"} testID="off-save"
          onPress={() => { if (!/^\d{4}-\d{2}-\d{2}$/.test(off.date) || off.date < today) { setOut((o) => ({ ...o, off: { ok: false, code: "local", text: "Choose today or a later date." } })); return; } void run("off", () => setDayOff(off.date)).then((r) => { if (r?.ok) void qc.invalidateQueries({ queryKey: ["coach-days-off"] }); }); }} />
        {(offs.data ?? []).map((o) => (
          <View key={o.date} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }} testID={`off-${o.date}`}>
            <Text>{o.date}</Text>
            <Button variant="secondary" label="Working again" disabled={busy !== null} onPress={() => void run("off", () => clearDay(o.date)).then((r) => { if (r?.ok) void qc.invalidateQueries({ queryKey: ["coach-days-off"] }); })} testID={`off-clear-${o.date}`} />
          </View>
        ))}
        {offs.isSuccess && !offs.data.length ? <Text variant="caption">No days off planned.</Text> : null}
      </Group>
    </ScrollView>
    </KeyboardAware>
  );
}

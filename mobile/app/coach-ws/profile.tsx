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
import { addDayOff, readHours, readMyCoach, saveHours, setListed, type Done, type HourRule } from "../../lib/coach/api";
import { coachKey } from "./_layout";
import { space } from "../../lib/theme";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** The coach's own settings: listed or paused, weekly hours, days off, the public profile, and the details MatchSlot approved. */
export default function CoachProfile() {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.session.user.id : "";
  const qc = useQueryClient();
  const me = useQuery({ queryKey: coachKey(uid), queryFn: async () => { const r = await readMyCoach(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const hours = useQuery({ queryKey: ["coach-hours"], queryFn: async () => { const r = await readHours(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const [week, setWeek] = useState<(HourRule | null)[] | null>(null);
  const [out, setOut] = useState<Record<string, Done | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const today = useToday(TZ);
  const [off, setOff] = useState({ date: shiftDate(today, 1), note: "" });
  useEffect(() => { if (hours.data && !week) setWeek(DAYS.map((_, i) => hours.data!.find((h) => h.weekday === i) ?? null)); }, [hours.data, week]);
  const run = async (part: string, f: () => Promise<Done>) => { if (busy) return; setBusy(part); try { const r = await f(); setOut((o) => ({ ...o, [part]: r })); return r; } finally { setBusy(null); } };
  if (me.isPending) return <Loading label="Loading" />;
  const c = me.data;
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="coach-profile">
      <Stack.Screen options={{ title: "Profile" }} />
      {c ? (
        <Card>
          <Text variant="label" testID="coach-listed-state">{c.status === "paused" || !c.listed ? "Paused: players don't see you" : "Listed: players can find you"}</Text>
          <Button variant="secondary" label={c.listed ? "Pause my listing" : "List me again"} busy={busy === "listed"}
            onPress={() => void run("listed", () => setListed(!c.listed)).then((r) => { if (r?.ok) void qc.invalidateQueries({ queryKey: coachKey(uid) }); })} testID="coach-listed-toggle" />
          <Outcome done={out.listed ?? null} />
        </Card>
      ) : null}
      <Card>
        {c ? <Row label="See my public profile" detail="As players see it" onPress={() => router.push({ pathname: "/coaches/[id]", params: { id: c.coach_id } })} /> : null}
        <Row label="Edit my details" detail="Description, lesson types and prices, qualifications, contact" onPress={() => router.push("/register-coach")} testID="coach-edit-details" last />
      </Card>

      <SectionTitle>Weekly hours</SectionTitle>
      <Group>
        {!week ? <Loading label="Loading hours" /> : DAYS.map((d, i) => (
          <View key={d} style={{ gap: space.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text variant="label">{d}</Text>
              <Chip label={week[i] ? "Not working" : "Working"} onPress={() => setWeek(week.map((w, j) => (j === i ? (w ? null : { weekday: i, start: "16:00", end: "21:00" }) : w)))} testID={`hours-toggle-${i}`} />
            </View>
            {week[i] ? <View style={{ flexDirection: "row", gap: space.sm }}>
              <View style={{ flex: 1 }}><TimeField label="From" value={week[i]!.start} onChange={(v) => setWeek(week.map((w, j) => (j === i && w ? { ...w, start: v } : w)))} /></View>
              <View style={{ flex: 1 }}><TimeField label="To" value={week[i]!.end} onChange={(v) => setWeek(week.map((w, j) => (j === i && w ? { ...w, end: v } : w)))} /></View>
            </View> : <Text variant="caption">Not working</Text>}
          </View>
        ))}
        <Outcome done={out.hours ?? null} testID="hours-outcome" />
        <Button label="Save weekly hours" busy={busy === "hours"} disabled={!week || (busy !== null && busy !== "hours")} testID="hours-save"
          onPress={() => {
            const rules = (week ?? []).filter((w): w is HourRule => !!w);
            if (rules.some((r) => r.start >= r.end)) { setOut((o) => ({ ...o, hours: { ok: false, code: "local", text: "Each day ends after it starts." } })); return; }
            void run("hours", () => saveHours(rules)).then((r) => { if (r?.ok) void qc.invalidateQueries({ queryKey: ["coach-hours"] }); });
          }} />
        <Text variant="caption">Hours guide your calendar and what players see. A lesson outside them asks you to confirm.</Text>
      </Group>

      <SectionTitle>Day off</SectionTitle>
      <Group>
        <Field label="Date (YYYY-MM-DD)" value={off.date} onChangeText={(t) => setOff({ ...off, date: t })} maxLength={10} testID="off-date" />
        <Field label="Note for yourself (optional)" value={off.note} onChangeText={(t) => setOff({ ...off, note: t })} maxLength={120} />
        <Outcome done={out.off ?? null} testID="off-outcome" />
        <Button variant="secondary" label="Add day off" busy={busy === "off"} disabled={busy !== null && busy !== "off"} testID="off-save"
          onPress={() => { if (!/^\d{4}-\d{2}-\d{2}$/.test(off.date) || off.date < today) { setOut((o) => ({ ...o, off: { ok: false, code: "local", text: "Choose today or a later date." } })); return; } void run("off", () => addDayOff(off.date, off.note)); }} />
      </Group>
    </ScrollView>
  );
}

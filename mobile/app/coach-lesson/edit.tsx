import { KeyboardAware } from "../../components/KeyboardAware";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clubLocalToUtc, hhmm} from "@shared/time";
import { useToday } from "../../lib/days";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Field, Group, TimeField } from "../../components/desk/form";
import { SectionTitle } from "../../components/desk/ui";
import { Loading } from "../../components/StateView";
import { TZ } from "../../components/coach/LessonRow";
import { useLessonSports } from "../../lib/sports";
import { displaySportName, usesCourts } from "../../lib/sportNames";
import {
  addParticipant, removeParticipant, createLesson, readApplicationOfferings, readClients, readLesson, updateLesson, usd, type LessonInput, type LessonKind,
} from "../../lib/coach/contract";
import { color, space } from "../../lib/theme";

/**
 * New or changed lesson (coach-managed; a future player request becomes a lesson through the same server call). The
 * server (Main's s12, 0159) refuses overlaps with the coach's other lessons, a full group, a past start and a stale
 * screen; its words are shown as they come. Changing who takes part goes through add/remove participant, one by one.
 */
export default function LessonEdit() {
  const p = useLocalSearchParams<{ id?: string; date?: string; client?: string }>();
  const today = useToday(TZ);
  const existing = useQuery({ queryKey: ["coach-lesson", p.id ?? ""], enabled: !!p.id, queryFn: async () => { const r = await readLesson(p.id!); if (!r.ok) throw new Error(r.text); return r.value; } });
  if (p.id && existing.isPending) return <Loading label="Loading the lesson" />;
  if (p.id && existing.isError) return <View style={{ padding: space.lg }}><Text>Couldn&apos;t load the lesson.</Text></View>;
  return <Form key={existing.data?.rev ?? "new"} lesson={existing.data ?? null} date={p.date ?? today} client={p.client ?? null} />;
}

function Form({ lesson, date, client }: { lesson: import("../../lib/coach/contract").Lesson | null; date: string; client: string | null }) {
  const qc = useQueryClient();
  const sports = useLessonSports();   // A12: only activities coaches can offer
  const offers = useQuery({ queryKey: ["coach-offerings"], queryFn: async () => { const r = await readApplicationOfferings(); return r.ok ? r.value : []; } });
  const clients = useQuery({ queryKey: ["coach-clients", ""], queryFn: async () => { const r = await readClients(""); if (!r.ok) throw new Error(r.text); return r.value; } });
  const [kind, setKind] = useState<LessonKind>(lesson?.kind ?? "individual");
  const [sport, setSport] = useState(lesson?.sport ?? "");
  const [day, setDay] = useState(lesson ? new Date(lesson.start).toLocaleDateString("en-CA", { timeZone: TZ }) : date);
  const [time, setTime] = useState(lesson ? hhmm(lesson.start, TZ) : "17:00");
  const [minutes, setMinutes] = useState(String(lesson?.minutes ?? 60));
  const [capacity, setCapacity] = useState(String(lesson?.capacity ?? 4));
  const [place, setPlace] = useState(lesson?.place_text ?? "");
  const [note, setNote] = useState(lesson?.note ?? "");
  const [picked, setPicked] = useState<{ client_id: string; price: string }[]>(
    lesson ? lesson.participants.map((x) => ({ client_id: x.client_id, price: String(x.price_cents / 100) })) : client ? [{ client_id: client, price: "" }] : []);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = useMemo(() => (clients.data ?? []).filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 20), [clients.data, q]);
  // the coach's own lesson types fill the length and price; they can be changed for this lesson
  const offer = (offers.data ?? []).find((o) => o.kind === kind && o.sport === sport);
  const priceFor = () => (offer ? String(offer.price_cents / 100) : "");
  const toggle = (id: string) => setPicked((x) => (x.some((y) => y.client_id === id) ? x.filter((y) => y.client_id !== id) : kind === "individual" ? [{ client_id: id, price: priceFor() }] : [...x, { client_id: id, price: priceFor() }]));
  const name = (id: string) => clients.data?.find((c) => c.id === id)?.name ?? "Client";

  const input = (): LessonInput | string => {
    if (!sport) return "Choose a sport.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "Check the date (YYYY-MM-DD).";
    if (!/^\d{2}:\d{2}$/.test(time)) return "Check the start time.";
    const m = Number(minutes);
    if (!Number.isInteger(m) || m < 15 || m > 480) return "Length: 15 to 480 minutes.";
    const cap = kind === "group" ? Number(capacity) : null;
    if (kind === "group" && (!Number.isInteger(cap) || cap! < 2 || cap! > 30)) return "Group size: 2 to 30.";
    if (kind === "individual" && picked.length > 1) return "An individual lesson has one client.";
    const parts = picked.map((x) => ({ client_id: x.client_id, price_cents: Math.round(Number(x.price || "0") * 100) }));
    if (parts.some((x) => !Number.isFinite(x.price_cents) || x.price_cents < 0)) return "Check the prices.";
    return { kind, sport, start: clubLocalToUtc(day, time, TZ).toISOString(), minutes: m, capacity: cap, place_club_id: lesson?.place_club_id ?? null,
      place_text: place.trim() || null, note: note.trim() || null, participants: parts };
  };
  const save = async () => {
    const v = input(); if (typeof v === "string") { setProblem(v); return; }
    if (!lesson && v.participants.some((x) => x.price_cents !== v.participants[0].price_cents)) { setProblem("A new lesson has one price for everyone; change a client's price after saving."); return; }
    setBusy(true); setProblem(null);
    try {
      const r = lesson ? await updateLesson(lesson.id, lesson.rev, v) : await createLesson(v);
      if (!r.ok) {
        // a stale screen, or a lost answer whose lesson was in fact saved (the retry overlaps it): read again
        if (r.code === "stale_lesson" || r.code === "lesson_overlap" || r.code === "client_time_taken" || r.code === "try_again") { await qc.invalidateQueries({ queryKey: ["coach-lesson"] }); await qc.invalidateQueries({ queryKey: ["coach-lessons"] }); }
        setProblem(r.text); return;
      }
      if (lesson) {
        // participants changed on this screen: removed first (frees room in a full group), then added at their price
        const before = new Set(lesson.participants.map((x) => x.client_id)), after = new Set(v.participants.map((x) => x.client_id));
        for (const x of lesson.participants) if (!after.has(x.client_id)) { const d = await removeParticipant(lesson.id, x.client_id); if (!d.ok) { setProblem(d.text); await qc.invalidateQueries({ queryKey: ["coach-lesson"] }); return; } }
        for (const x of v.participants) if (!before.has(x.client_id)) { const d = await addParticipant(lesson.id, x.client_id, x.price_cents); if (!d.ok) { setProblem(d.text); await qc.invalidateQueries({ queryKey: ["coach-lesson"] }); return; } }
      }
      await qc.invalidateQueries({ queryKey: ["coach-lessons"] });
      await qc.invalidateQueries({ queryKey: ["coach-lesson"] });
      if (lesson) router.back(); else router.replace({ pathname: "/coach-lesson/[id]", params: { id: r.value as string } });
    } finally { setBusy(false); }
  };

  return (
    <KeyboardAware>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="lesson-edit">
      <Stack.Screen options={{ title: lesson ? "Change lesson" : "New lesson" }} />
      <Group>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Chip role="radio" label="Individual" selected={kind === "individual"} onPress={() => { setKind("individual"); setPicked((x) => x.slice(0, 1)); }} testID="le-individual" />
          <Chip role="radio" label="Group" selected={kind === "group"} onPress={() => setKind("group")} testID="le-group" />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {sports.map((x) => <Chip key={x.code} role="radio" label={x.name} selected={sport === x.code} onPress={() => setSport(x.code)} testID={`le-sport-${x.code}`} />)}
        </View>
        <Field label="Date (YYYY-MM-DD)" value={day} onChangeText={setDay} maxLength={10} testID="le-date" />
        <TimeField label="Start" value={time} onChange={setTime} testID="le-time" />
        <Field label="Length (minutes)" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" maxLength={3} testID="le-minutes" />
        {kind === "group" ? <Field label="Largest group" value={capacity} onChangeText={setCapacity} keyboardType="number-pad" maxLength={2} testID="le-capacity" /> : null}
        <Field label="Place" hint={sport && !usesCourts(sport) ? "A club, a studio or an address" : "A club, a court or an address"} value={place} onChangeText={setPlace} maxLength={160} testID="le-place" />
      </Group>

      <SectionTitle>{kind === "group" ? `Participants (${picked.length}/${capacity || "?"})` : "Client"}</SectionTitle>
      <Group>
        {picked.map((x, i) => (
          <View key={x.client_id} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <Text style={{ flex: 1 }}>{name(x.client_id)}</Text>
            <Field label="Price (US$)" value={x.price} onChangeText={(t) => setPicked((y) => y.map((z, j) => (j === i ? { ...z, price: t } : z)))} keyboardType="decimal-pad" maxLength={7} testID={`le-price-${x.client_id}`} />
            <Chip label="Remove" onPress={() => toggle(x.client_id)} />
          </View>
        ))}
        <Field label="Find a client" value={q} onChangeText={setQ} testID="le-client-search" />
        {clients.isPending ? <Loading label="Loading clients" /> : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {shown.filter((c) => !picked.some((x) => x.client_id === c.id)).map((c) => <Chip key={c.id} label={c.name} onPress={() => toggle(c.id)} testID={`le-client-${c.id}`} />)}
          </View>
        )}
        <Button variant="secondary" label="New client" onPress={() => router.push("/coach-ws/clients")} />
        {offer ? <Text variant="caption">Your {kind} {displaySportName(sport).toLowerCase()} price: {usd(offer.price_cents)}{kind === "group" ? " per person" : ""}.</Text> : null}
      </Group>

      <Field label="Note for yourself (optional)" value={note} onChangeText={setNote} maxLength={300} multiline testID="le-note" />
      {problem ? <Text accessibilityRole="alert" style={{ color: color.danger }} testID="le-problem">{problem}</Text> : null}
      <Button label={lesson ? "Save the change" : "Create the lesson"} busy={busy} onPress={() => void save()} testID="le-save" />
    </ScrollView>
    </KeyboardAware>
  );
}

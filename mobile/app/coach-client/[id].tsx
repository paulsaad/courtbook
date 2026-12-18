import { useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Field, Group } from "../../components/desk/form";
import { Card, SectionTitle } from "../../components/desk/ui";
import { Loading } from "../../components/StateView";
import { LessonRow } from "../../components/coach/LessonRow";
import { readClient, saveClient, usd } from "../../lib/coach/contract";
import { color, space } from "../../lib/theme";

/** One client: contact, private notes, totals, upcoming lessons and history (with this coach only). */
export default function ClientDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["coach-client", id], staleTime: 0, queryFn: async () => { const r = await readClient(id); if (!r.ok) throw new Error(r.text); return r.value; } });
  const [edit, setEdit] = useState<{ name: string; phone: string; notes: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isPending) return <Loading label="Loading the client" />;
  if (q.isError) return <View style={{ padding: space.lg }}><Stack.Screen options={{ title: "Client" }} /><Text testID="client-gone">This client isn&apos;t available.</Text></View>;
  const c = q.data;
  const now = Date.now();
  const upcoming = c.history.filter((l) => l.status === "scheduled" && new Date(l.start).getTime() > now).sort((a, b) => a.start.localeCompare(b.start));
  const past = c.history.filter((l) => !upcoming.includes(l)).sort((a, b) => b.start.localeCompare(a.start));
  const save = async () => {
    if (!edit) return;
    if (!edit.name.trim()) { setMsg("Write the client's name."); return; }
    setBusy(true);
    try { const r = await saveClient(c.id, edit); if (!r.ok) { setMsg(r.text); return; } setEdit(null); setMsg(null); await qc.invalidateQueries({ queryKey: ["coach-client", id] }); await qc.invalidateQueries({ queryKey: ["coach-clients"] }); } finally { setBusy(false); }
  };
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="client-detail">
      <Stack.Screen options={{ title: c.name }} />
      {edit ? (
        <Group>
          <Field label="Name" value={edit.name} onChangeText={(t) => setEdit({ ...edit, name: t })} maxLength={80} testID="client-edit-name" />
          <Field label="Phone" value={edit.phone} onChangeText={(t) => setEdit({ ...edit, phone: t })} keyboardType="phone-pad" maxLength={20} />
          <Field label="Private notes" value={edit.notes} onChangeText={(t) => setEdit({ ...edit, notes: t })} maxLength={500} multiline testID="client-edit-notes" />
          {msg ? <Text accessibilityRole="alert" style={{ color: color.danger }}>{msg}</Text> : null}
          <Button label="Save" busy={busy} onPress={() => void save()} testID="client-edit-save" />
          <Button variant="quiet" label="Cancel" onPress={() => setEdit(null)} />
        </Group>
      ) : (
        <Card>
          <Text variant="label">{c.name}{c.linked ? " · MatchSlot player" : ""}</Text>
          {c.phone ? <Text onPress={() => void Linking.openURL(`tel:${c.phone!.replace(/\s/g, "")}`)} style={{ color: color.cedar }}>{c.phone}</Text> : null}
          {c.notes ? <Text variant="secondary" testID="client-notes-text">{c.notes}</Text> : null}
          <Text variant="caption" testID="client-owing">{c.unpaid_cents ? `${usd(c.unpaid_cents)} owing` : "Nothing owing"}</Text>
          <Button variant="secondary" label="Edit" onPress={() => setEdit({ name: c.name, phone: c.phone ?? "", notes: c.notes ?? "" })} testID="client-edit" />
        </Card>
      )}
      <Button label="New lesson with this client" onPress={() => router.push({ pathname: "/coach-lesson/edit", params: { client: c.id } })} testID="client-new-lesson" />
      <SectionTitle>Upcoming</SectionTitle>
      {upcoming.length ? upcoming.map((l) => <LessonRow key={l.id} l={l} showDate />) : <Card><Text variant="secondary">No lessons ahead.</Text></Card>}
      <SectionTitle>History</SectionTitle>
      {past.length ? past.map((l) => (
        <View key={l.id} style={{ gap: 2 }}>
          <LessonRow l={l} showDate />
          <Text variant="caption">{l.mine.attended === true ? "Came" : l.mine.attended === false ? "Didn't come" : "Attendance not recorded"} · paid {usd(l.mine.paid_cents)} of {usd(l.mine.price_cents)}</Text>
        </View>
      )) : <Card><Text variant="secondary">No past lessons.</Text></Card>}
    </ScrollView>
  );
}

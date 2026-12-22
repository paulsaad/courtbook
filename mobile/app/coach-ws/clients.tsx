import { offline, Offline } from "../../components/coach/LessonRow";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePullRefresh } from "../../lib/pullRefresh";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Field, Group } from "../../components/desk/form";
import { Card, SectionTitle } from "../../components/desk/ui";
import { Loading } from "../../components/StateView";
import { readClients, saveClient, usd } from "../../lib/coach/contract";
import { color, radius, space } from "../../lib/theme";

/** The coach's private client list: only this coach sees it (the server's rule). Search, filter, add. */
export default function Clients() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "unpaid" | "upcoming">("all");
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", phone: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["coach-clients", q.trim()], staleTime: 0, queryFn: async () => { const r = await readClients(q); if (!r.ok) throw new Error(r.text); return r.value; } });
  const pull = usePullRefresh(() => list.refetch());
  const shown = (list.data ?? []).filter((c) => filter === "all" || (filter === "unpaid" ? c.unpaid_cents > 0 : c.upcoming > 0));
  const add = async () => {
    if (!f.name.trim()) { setMsg("Write the client's name."); return; }
    if (f.phone.trim() && !/^\+?[0-9 ]{7,20}$/.test(f.phone.trim())) { setMsg("Check the phone number."); return; }
    setBusy(true);
    try {
      const r = await saveClient(null, f);
      if (!r.ok) { setMsg(r.text); return; }
      setF({ name: "", phone: "", notes: "" }); setAdding(false); setMsg(null);
      await qc.invalidateQueries({ queryKey: ["coach-clients"] });
      router.push({ pathname: "/coach-client/[id]", params: { id: r.value } });
    } finally { setBusy(false); }
  };
  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="coach-clients"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      <Stack.Screen options={{ title: "Clients" }} />
      <Field label="Search by name or phone" value={q} onChangeText={setQ} autoCorrect={false} testID="clients-search" />
      <View style={{ flexDirection: "row", gap: space.sm }}>
        {(["all", "upcoming", "unpaid"] as const).map((k) => <Chip key={k} role="radio" label={k === "all" ? "All" : k === "upcoming" ? "With lessons ahead" : "Owing"} selected={filter === k} onPress={() => setFilter(k)} testID={`clients-filter-${k}`} />)}
      </View>
      {adding ? (
        <Group>
          <SectionTitle>New client</SectionTitle>
          <Field label="Name" value={f.name} onChangeText={(t) => setF({ ...f, name: t })} maxLength={80} testID="client-name" />
          <Field label="Phone (optional)" value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} keyboardType="phone-pad" maxLength={20} testID="client-phone" />
          <Field label="Private notes (optional)" value={f.notes} onChangeText={(t) => setF({ ...f, notes: t })} maxLength={500} multiline testID="client-notes" />
          {msg ? <Text accessibilityRole="alert" style={{ color: color.danger }}>{msg}</Text> : null}
          <Button label="Save client" busy={busy} onPress={() => void add()} testID="client-save" />
          <Button variant="quiet" label="Cancel" onPress={() => { setAdding(false); setMsg(null); }} />
        </Group>
      ) : <Button variant="secondary" label="Add a client" onPress={() => setAdding(true)} testID="clients-add" />}
      {offline(list) ? <Offline what="Your clients" /> : list.isPending ? <Loading label="Loading clients" /> : list.isError ? <Card><Text>Couldn&apos;t load your clients. Pull to try again.</Text></Card>
        : shown.length === 0 ? <Card><Text variant="secondary" testID="clients-none">{q || filter !== "all" ? "No client matches." : "No clients yet. Add one, or add someone while creating a lesson."}</Text></Card>
        : shown.map((c) => (
          <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/coach-client/[id]", params: { id: c.id } })} testID={`client-${c.id}`}
            style={({ pressed }) => ({ padding: space.md, borderRadius: radius.md, backgroundColor: color.card, opacity: pressed ? 0.85 : 1, gap: 2 })}>
            <Text variant="label">{c.name}</Text>
            <Text variant="caption">{[c.phone, c.upcoming ? `${c.upcoming} upcoming` : null, c.unpaid_cents ? `${usd(c.unpaid_cents)} owing` : null].filter(Boolean).join(" · ") || "No lessons yet"}</Text>
          </Pressable>
        ))}
    </ScrollView>
    </KeyboardAware>
  );
}

import { DISPLAY_LOCALE, isArabic, tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { Alert, RefreshControl, ScrollView, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hhmm } from "@shared/time";
import { usePullRefresh } from "../../lib/pullRefresh";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Field, Group } from "../../components/desk/form";
import { Card, SectionTitle } from "../../components/desk/ui";
import { Loading } from "../../components/StateView";
import { TZ, offline, Offline } from "../../components/coach/LessonRow";
import { useSportName } from "../../lib/sportNames";
import { cancelLesson, owed, readLesson, setAttendance, setPayment, usd, type Participant, type PayMethod } from "../../lib/coach/contract";
import { color, space } from "../../lib/theme";

/** One lesson: when, where, who; attendance and payment per participant; change or cancel. Figures are the server's. */
export default function LessonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const sport = useSportName();
  const q = useQuery({ queryKey: ["coach-lesson", id], staleTime: 0, queryFn: async () => { const r = await readLesson(id); if (!r.ok) throw new Error(r.text); return r.value; } });
  const pull = usePullRefresh(() => q.refetch());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [paying, setPaying] = useState<{ client: string; amount: string; method: PayMethod } | null>(null);
  if (offline(q)) return <View style={{ padding: space.lg }}><Stack.Screen options={{ title: "Lesson" }} /><Offline what="The lesson will" /></View>;
  if (q.isPending) return <Loading label="Loading the lesson" />;
  if (q.isError) return <View style={{ padding: space.lg, gap: space.md }}><Stack.Screen options={{ title: "Lesson" }} /><Text testID="lesson-gone">{q.error.message}</Text><Button variant="secondary" label="Try again" onPress={() => void q.refetch()} /><Button variant="secondary" label="Back" onPress={() => router.back()} /></View>;
  const l = q.data;
  const end = new Date(new Date(l.start).getTime() + l.minutes * 60_000);
  const past = end.getTime() < Date.now();
  const cancelled = l.status === "cancelled";
  const refresh = async () => { await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ["coach-lessons"] }), qc.invalidateQueries({ queryKey: ["coach-revenue"] }), qc.invalidateQueries({ queryKey: ["coach-clients"] })]); };
  const act = async (key: string, f: () => Promise<import("../../lib/coach/contract").Done>, ok: string) => {
    if (busy) return; setBusy(key); setMsg(null);
    try { const r = await f(); setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.text }); if (r.ok || r.code === "stale_revision") await refresh(); } finally { setBusy(null); }
  };
  const onCancel = () => Alert.alert("Cancel this lesson?", "Each participant gets a notice. The lesson stays in your history as cancelled.", [
    { text: "Keep it", style: "cancel" },
    { text: "Cancel the lesson", style: "destructive", onPress: () => void act("cancel", () => cancelLesson(l.id, l.rev, ""), "Cancelled. The participants were told.") },
  ]);
  const pay = (p: Participant) => setPaying({ client: p.client_id, amount: String(owed(p) / 100 || p.price_cents / 100), method: p.method ?? "cash" });
  const savePay = () => {
    if (!paying) return;
    const p = l.participants.find((x) => x.client_id === paying.client)!;
    const add = Math.round(Number(paying.amount) * 100);
    if (!Number.isFinite(add) || add < 0) { setMsg({ ok: false, text: "Check the amount." }); return; }
    void act(`pay-${p.client_id}`, () => setPayment(p.id, Math.min(p.price_cents, p.paid_cents + add), paying.method), "Payment recorded.").then(() => setPaying(null));
  };
  return (
    <KeyboardAware>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="lesson-detail"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      <Stack.Screen options={{ title: l.kind === "group" ? "Group lesson" : "Lesson" }} />
      <Card>
        <Text variant="label">{new Date(l.start).toLocaleDateString(DISPLAY_LOCALE, { timeZone: TZ, weekday: "long", day: "numeric", month: "long" })} · {hhmm(l.start, TZ)}–{hhmm(end, TZ)}</Text>
        <Text>{sport(l.sport)} · {l.kind === "group" ? `Group, ${l.participants.length} of ${l.capacity}` : "Individual"}</Text>
        <Text variant="secondary">{l.place_name ?? l.place_text ?? "Place not set"}</Text>
        {l.note ? <Text noTranslate variant="caption">{l.note}</Text> : null}
        {cancelled ? <Text style={{ color: color.danger }} testID="lesson-cancelled">Cancelled</Text> : null}
      </Card>

      <SectionTitle>{l.kind === "group" ? "Participants" : "Client"}</SectionTitle>
      {l.participants.length === 0 ? <Card><Text variant="secondary">No one added yet.</Text></Card> : l.participants.map((p) => (
        <Card key={p.client_id}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text variant="label" onPress={() => router.push({ pathname: "/coach-client/[id]", params: { id: p.client_id } })}>{p.name}</Text>
            <Text testID={`pay-state-${p.client_id}`} style={{ color: owed(p) ? color.danger : color.cedarDeep }}>{owed(p) ? `${usd(owed(p))} unpaid` : "Paid"}</Text>
          </View>
          <Text variant="caption">Price {usd(p.price_cents)} · paid {usd(p.paid_cents)}{p.method ? ` (${isArabic ? tr(p.method[0].toUpperCase() + p.method.slice(1)) : p.method})` : ""}</Text>
          {!cancelled ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            <>
              <Chip role="radio" label="Came" selected={p.attended === true} onPress={() => void act(`att-${p.client_id}`, () => setAttendance(p.id, true), "Attendance saved.")} testID={`att-yes-${p.client_id}`} />
              <Chip role="radio" label="Didn't come" selected={p.attended === false} onPress={() => void act(`att-${p.client_id}`, () => setAttendance(p.id, false), "Attendance saved.")} testID={`att-no-${p.client_id}`} />
            </>
            {owed(p) ? <Chip label="Record payment" onPress={() => pay(p)} testID={`pay-${p.client_id}`} /> : <Chip label="Correct payment" onPress={() => setPaying({ client: p.client_id, amount: "0", method: p.method ?? "cash" })} testID={`pay-fix-${p.client_id}`} />}
          </View> : null}
          {paying?.client === p.client_id ? (
            <Group>
              <Field label={owed(p) ? "Amount received now (US$)" : "Set the total paid (US$)"} value={paying.amount} onChangeText={(t) => setPaying({ ...paying, amount: t })} keyboardType="decimal-pad" maxLength={7} testID="pay-amount" />
              <View style={{ flexDirection: "row", gap: space.sm }}>
                {(["cash", "transfer", "other"] as PayMethod[]).map((m) => <Chip key={m} role="radio" label={m === "cash" ? "Cash" : m === "transfer" ? "Transfer" : "Other"} selected={paying.method === m} onPress={() => setPaying({ ...paying, method: m })} />)}
              </View>
              <Button label="Save payment" busy={busy === `pay-${p.client_id}`} onPress={owed(p) ? savePay : () => {
                const total = Math.round(Number(paying.amount) * 100);
                if (!Number.isFinite(total) || total < 0 || total > p.price_cents) { setMsg({ ok: false, text: `Enter 0 to ${usd(p.price_cents)}.` }); return; }
                void act(`pay-${p.client_id}`, () => setPayment(p.id, total, total ? paying.method : null), "Payment corrected.").then(() => setPaying(null));
              }} testID="pay-save" />
            </Group>
          ) : null}
        </Card>
      ))}
      {msg ? <Text accessibilityRole={msg.ok ? undefined : "alert"} style={{ color: msg.ok ? color.cedarDeep : color.danger }} testID="lesson-msg">{msg.text}</Text> : null}
      <Button variant="secondary" label="Message the players" onPress={() => router.push({ pathname: "/lesson-chat/[id]", params: { id: l.id } })} testID="lesson-chat-open" />
      {!cancelled && !past ? <>
        <Button variant="secondary" label="Change time, place or people" onPress={() => router.push({ pathname: "/coach-lesson/edit", params: { id: l.id } })} testID="lesson-change" />
        <Button variant="secondary" label="Cancel the lesson" busy={busy === "cancel"} onPress={onCancel} testID="lesson-cancel" />
      </> : null}
    </ScrollView>
    </KeyboardAware>
  );
}

import { tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { requireClub } from "../../components/desk/RequireClub";
import { Card, NotYet, Row, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { Field, Group, Outcome } from "../../components/desk/form";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { deskKey, useDesk } from "../../lib/desk/context";
import { addCourt, readCourts, setCourtActive, updateCourt, type Court, type Done } from "../../lib/desk/manage";
import type { RpcClient } from "../../lib/desk/source";
import { useSportName, useCourtSports } from "../../lib/sports";
import { supabase } from "../../lib/supabase";
import { space } from "../../lib/theme";

/**
 * Courts from the phone (16 Dec, Paul's decision 3): add, rename, change sport or surface, take out of service and back.
 * The same table and rules as the website (managers and owners under the database's row rules); a court is never
 * deleted here, so its bookings stay. Taking one out of service asks first.
 */
const client = supabase as unknown as RpcClient;

function Courts() {
  const d = useDesk();
  const club = d.club!;
  const qc = useQueryClient();
  const sports = useCourtSports();   // A13: only activities played on courts
  const sportName = useSportName();
  const courts = useQuery({ queryKey: deskKey(d, "manage-courts"), enabled: !d.useSample, queryFn: () => readCourts(client, club.club_id) });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState({ name: "", sport: sports[0]?.code ?? "padel", surface: "" });
  const [out, setOut] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const after = async (r: Done | Done<Court>) => {
    setOut(r.ok ? { ok: true, value: null } : r);
    if (r.ok) await Promise.all([courts.refetch(), qc.invalidateQueries({ queryKey: deskKey(d, "info") }), qc.invalidateQueries({ queryKey: deskKey(d, "onboarding") })]);
  };
  const run = async (f: () => Promise<Done | Done<Court>>) => { setBusy(true); try { await after(await f()); } finally { setBusy(false); } };

  if (d.useSample) return <View style={{ padding: space.lg }}><SampleBanner /><NotYet title="Not in the sample club" body="Courts are changed on a real club only." /></View>;
  if (courts.isLoading) return <Loading label="Loading courts" />;
  if (!courts.data?.ok) return <View style={{ padding: space.lg }}><NotYet title="Couldn't read the courts" body={courts.data?.text ?? "Check the connection and try again."} /><Button variant="secondary" label="Try again" onPress={() => void courts.refetch()} /></View>;
  const list = courts.data.value;
  return (
    <KeyboardAware>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="desk-courts">
      <SectionTitle>{`Courts (${list.filter((k) => k.active).length} in service)`}</SectionTitle>
      <Card style={{ padding: 0 }}>
        {list.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary">No courts yet. Add the first one below.</Text></View> : list.map((k, i) => (
          <View key={k.id}>
            <Row label={k.name} detail={[sportName(k.sport), k.surface, k.active ? null : "out of service"].filter(Boolean).join(" · ")} last={i === list.length - 1 && open !== k.id}
              onPress={() => { setOut(null); setOpen(open === k.id ? null : k.id); }} testID={`court-${i}`} />
            {open === k.id ? <EditCourt court={k} busy={busy} sports={sports} run={run} /> : null}
          </View>
        ))}
      </Card>
      <Outcome done={out} testID="courts-outcome" />
      <SectionTitle>Add a court</SectionTitle>
      <Group>
        <Field label="Name" value={adding.name} onChangeText={(t) => setAdding({ ...adding, name: t })} maxLength={40} placeholder={tr("Court 1")} testID="court-new-name" />
        <Text variant="label">Sport</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {sports.map((sp) => <Chip key={sp.code} role="radio" label={sp.name} selected={adding.sport === sp.code} onPress={() => setAdding({ ...adding, sport: sp.code })} testID={`court-new-sport-${sp.code}`} />)}
        </View>
        <Field label="Surface (optional)" value={adding.surface} onChangeText={(t) => setAdding({ ...adding, surface: t })} maxLength={40} placeholder={tr("Artificial grass, indoor")} testID="court-new-surface" />
        <Button label="Add court" busy={busy} disabled={!adding.name.trim()} testID="court-add"
          onPress={() => run(async () => { const r = await addCourt(client, club.club_id, { name: adding.name, sport: adding.sport, surface: adding.surface }); if (r.ok) setAdding({ ...adding, name: "", surface: "" }); return r; })} />
      </Group>
    </ScrollView>
    </KeyboardAware>
  );
}

function EditCourt({ court, busy, sports, run }: { court: Court; busy: boolean; sports: { code: string; name: string }[]; run: (f: () => Promise<Done>) => Promise<void> }) {
  const [f, setF] = useState({ name: court.name, sport: court.sport, surface: court.surface ?? "" });
  const changed = f.name !== court.name || f.sport !== court.sport || f.surface !== (court.surface ?? "");
  const toggle = () => {
    if (!court.active) { void run(() => setCourtActive(client, court.id, true)); return; }
    Alert.alert(`Take ${court.name} out of service?`, "Players can't book it any more. Bookings already made stay valid; contact those players if they can't play.", [
      { text: "Keep it in service", style: "cancel" },
      { text: "Take out of service", style: "destructive", onPress: () => void run(() => setCourtActive(client, court.id, false)) },
    ]);
  };
  return (
    <View style={{ padding: space.lg, gap: space.md }} testID="court-edit">
      <Field label="Name" value={f.name} onChangeText={(t) => setF({ ...f, name: t })} maxLength={40} testID="court-edit-name" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {sports.map((sp) => <Chip key={sp.code} role="radio" label={sp.name} selected={f.sport === sp.code} onPress={() => setF({ ...f, sport: sp.code })} testID={`court-edit-sport-${sp.code}`} />)}
      </View>
      <Field label="Surface (optional)" value={f.surface} onChangeText={(t) => setF({ ...f, surface: t })} maxLength={40} testID="court-edit-surface" />
      <Button label="Save" busy={busy} disabled={!changed} onPress={() => run(() => updateCourt(client, court.id, f))} testID="court-save" />
      <Button variant="secondary" label={court.active ? "Take out of service" : "Put back in service"} disabled={busy} onPress={toggle} testID="court-toggle" />
    </View>
  );
}

export default requireClub(Courts, "settings_edit");

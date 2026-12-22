import { KeyboardAware } from "../../components/KeyboardAware";
import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { requireClub } from "../../components/desk/RequireClub";
import { Card, NotYet, Row, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { Field, Group, Outcome, TimeField } from "../../components/desk/form";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { deskKey, useDesk } from "../../lib/desk/context";
import { DAY_SHORT, daysText, readPriceRules, setBasePrices, type Done, type PriceRule } from "../../lib/desk/manage";
import type { RpcClient } from "../../lib/desk/source";
import { supabase } from "../../lib/supabase";
import { space } from "../../lib/theme";

/**
 * Prices from the phone (16 Dec, Paul's decision 3): one price for every opening hour plus up to 6 busy-hour prices,
 * through the website's call (set_club_base_prices), which writes rules that never overlap and checks them against the
 * opening hours. Saving replaces the club's whole-club prices, so the phone says so and asks first.
 */
const client = supabase as unknown as RpcClient;
type PeakForm = { start: string; end: string; price: string; days: number };
const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const amount = (t: string) => (/^\d{1,4}(\.\d{1,2})?$/.test(t.trim()) ? Number(t) : null);
const hhmm = (t: string) => t.slice(0, 5);

/** The most used price is the base; the others become busy-hour prices to edit (same days, times and prices). */
export function formFrom(rules: PriceRule[]): { base: string; peaks: PeakForm[] } {
  if (!rules.length) return { base: "", peaks: [] };
  const count = new Map<number, number>();
  for (const r of rules) count.set(r.price_usd, (count.get(r.price_usd) ?? 0) + 1);
  const base = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const peaks = rules.filter((r) => r.price_usd !== base).slice(0, 6)
    .map((r) => ({ start: hhmm(r.start_time), end: hhmm(r.end_time) === "00:00" ? "24:00" : hhmm(r.end_time), price: String(r.price_usd), days: r.weekday_mask }));
  return { base: String(base), peaks };
}

function Prices() {
  const d = useDesk();
  const club = d.club!;
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: deskKey(d, "manage-prices"), enabled: !d.useSample, queryFn: () => readPriceRules(client, club.club_id) });
  if (d.useSample) return <View style={{ padding: space.lg }}><SampleBanner /><NotYet title="Not in the sample club" body="Prices are changed on a real club only." /></View>;
  if (rules.isLoading) return <Loading label="Loading prices" />;
  if (!rules.data?.ok) return <View style={{ padding: space.lg }}><NotYet title="Couldn't read the prices" body={rules.data?.text ?? "Check the connection and try again."} /><Button variant="secondary" label="Try again" onPress={() => void rules.refetch()} /></View>;
  // 18 Dec: not rebuilt on new data (a key on the update time threw away unsaved edits on any refresh, e.g. returning to
  // the app, and hid "Saved."); the editor follows new values only while it has no pending edits
  return <Editor rules={rules.data.value} onSaved={async () => {
    await Promise.all([rules.refetch(), qc.invalidateQueries({ queryKey: deskKey(d, "onboarding") })]);
  }} />;
}

function Editor({ rules, onSaved }: { rules: PriceRule[]; onSaved: () => Promise<void> }) {
  const d = useDesk();
  const club = d.club!;
  const start = formFrom(rules);
  const [base, setBase] = useState(start.base);
  const [peaks, setPeaks] = useState<PeakForm[]>(start.peaks);
  const [out, setOut] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const prev = useRef(rules);
  useEffect(() => {
    const was = prev.current; prev.current = rules;
    if (was === rules) return;
    const old = formFrom(was), next = formFrom(rules);
    if (base === old.base && JSON.stringify(peaks) === JSON.stringify(old.peaks)) { setBase(next.base); setPeaks(next.peaks); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules]);
  const setPeak = (i: number, p: Partial<PeakForm>) => setPeaks(peaks.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const local = (): string | null => {
    if (amount(base) === null) return "Enter the price per booking hour, for example 20.";
    for (const p of peaks) {
      if (!/^\d{2}:\d{2}$/.test(p.start) || !/^\d{2}:\d{2}$/.test(p.end)) return "Times are written HH:MM, for example 18:00.";
      if (amount(p.price) === null) return "Each busy-hour price needs an amount.";
      if (!p.days) return "Each busy-hour price needs at least one day.";
    }
    return null;
  };
  const save = async () => {
    const bad = local();
    if (bad) { setOut({ ok: false, code: "local", text: bad }); return; }
    setBusy(true);
    try {
      const r = await setBasePrices(client, club.club_id, amount(base)!, peaks.map((p) => ({ start: p.start, end: p.end, price: amount(p.price)!, days: p.days })));
      setOut(r);
      if (r.ok) await onSaved();
    } finally { setBusy(false); }
  };
  const ask = () => rules.length
    ? Alert.alert("Replace the club's prices?", "The prices below replace the club's current prices for all courts. Bookings already made keep their price.", [
      { text: "Cancel", style: "cancel" }, { text: "Replace prices", onPress: () => void save() }])
    : void save();
  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="desk-prices">
      <SectionTitle>Now</SectionTitle>
      <Card style={{ padding: 0 }}>
        {rules.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary" testID="prices-none">No prices yet. Players can't book until every opening hour has a price.</Text></View>
          : rules.map((r, i) => <Row key={i} label={`${hhmm(r.start_time)}–${hhmm(r.end_time)} · ${money(r.price_usd)} per hour`} detail={daysText(r.weekday_mask)} last={i === rules.length - 1} />)}
      </Card>
      <SectionTitle>Set prices</SectionTitle>
      <Group>
        <Field label="Price per hour, all opening hours (US$)" value={base} onChangeText={setBase} keyboardType="decimal-pad" maxLength={7} placeholder="20" testID="price-base" />
        {peaks.map((p, i) => (
          <View key={i} style={{ gap: space.sm }} testID={`peak-${i}`}>
            <Text variant="label">{`Busy-hour price ${i + 1}`}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" }}>
              <TimeField label={`Busy-hour price ${i + 1}, from`} value={p.start} onChange={(v) => setPeak(i, { start: v })} testID={`peak-${i}-start`} />
              <Text>to</Text>
              <TimeField label={`Busy-hour price ${i + 1}, until`} value={p.end} onChange={(v) => setPeak(i, { end: v })} testID={`peak-${i}-end`} />
            </View>
            <Field label="Price per hour (US$)" value={p.price} onChangeText={(t) => setPeak(i, { price: t })} keyboardType="decimal-pad" maxLength={7} testID={`peak-${i}-price`} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
              {DAY_SHORT.map((dn, k) => <Chip key={dn} label={dn} selected={!!(p.days & (1 << k))} onPress={() => setPeak(i, { days: p.days ^ (1 << k) })} testID={`peak-${i}-day-${k}`} />)}
            </View>
            <Button variant="quiet" label="Remove this busy-hour price" onPress={() => setPeaks(peaks.filter((_, j) => j !== i))} testID={`peak-${i}-remove`} />
          </View>
        ))}
        {peaks.length < 6 ? <Button variant="secondary" label="Add a busy-hour price" onPress={() => setPeaks([...peaks, { start: "18:00", end: "22:00", price: "", days: 127 }])} testID="peak-add" /> : null}
        <Outcome done={out} testID="prices-outcome" />
        <Button label="Save prices" busy={busy} onPress={ask} testID="prices-save" />
      </Group>
      <Text variant="caption">Prices are per hour of booking, for every court. Busy-hour prices must fall within the opening hours and must not overlap on the same day.</Text>
    </ScrollView>
    </KeyboardAware>
  );
}

export default requireClub(Prices, "settings_edit");

import { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import * as Crypto from "expo-crypto";
import { Text } from "../Text";
import { Button } from "../Button";
import { Chip } from "../Chip";
import { REMOVAL_IDENTITY, REMOVAL_REASONS, removeGuestDetails } from "../../lib/desk/manage";
import type { RpcClient } from "../../lib/desk/source";
import type { CustomerBooking } from "../../lib/desk/types";
import { supabase } from "../../lib/supabase";
import { ltr, tr } from "../../lib/i18n";
import { color, radius, space } from "../../lib/theme";

/**
 * A walk-in customer's privacy request on the phone (Paul 22 Dec: club parity, with care against accidental deletion).
 * The same safeguards as the website, plus a last confirmation:
 *  - shown to managers and owners, for walk-in customers only (the caller decides; the database refuses anyone else);
 *  - bookings are ticked ONE BY ONE, none pre-ticked (two people can share a name or a phone); upcoming and unfinished
 *    bookings are not offered at all;
 *  - how it was asked and how identity was checked are both required; nothing typed is stored (no name, no ID number);
 *  - a confirmation tick, then a final dialog saying it can't be undone;
 *  - one request id per attempt: a lost answer re-sent is the same removal, never a second one.
 */
const client = supabase as unknown as RpcClient;

export function RemoveGuest({ club, visits, label, onDone }: { club: string; visits: CustomerBooking[]; label: (b: CustomerBooking) => string; onDone: () => void }) {
  const offered = useMemo(() => visits.filter((v) => !v.upcoming && v.status !== "pending"), [visits]);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState(REMOVAL_REASONS[0][0]);
  const [identity, setIdentity] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const [request, setRequest] = useState(() => Crypto.randomUUID());
  if (out?.ok) return <Text accessibilityRole="alert" style={{ color: color.cedar }} testID="remove-guest-done">{out.text}</Text>;
  if (!open) return <Button variant="quiet" label="Remove this customer's details (privacy request)" onPress={() => setOpen(true)} testID="remove-guest-open" />;
  const toggle = (id: string) => { setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]); setRequest(Crypto.randomUUID()); };   // a new selection is a new attempt
  const ready = picked.length > 0 && !!identity && checked && !busy;
  const send = () => Alert.alert("Remove their details?", picked.length === 1 ? "Their name and phone are removed from 1 booking, with its notes. This can't be undone." : `Their name and phone are removed from ${picked.length} bookings, with their notes. This can't be undone.`, [
    { text: "Cancel", style: "cancel" },
    { text: "Remove", style: "destructive", onPress: () => void (async () => {
      setBusy(true);
      const r = await removeGuestDetails(client, club, { bookings: picked, reason, identity, request });
      setBusy(false);
      if (r.ok) { setOut({ ok: true, text: `Removed from ${r.value.bookings === 1 ? "1 booking" : `${r.value.bookings} bookings`}: the name and phone are gone. Reference ${ltr(r.value.reference)}: keep it with the request. Amounts and dates stay in the club's records.` }); onDone(); }
      else setOut({ ok: false, text: r.text });
    })() },
  ]);
  return (
    <View style={st.box} testID="remove-guest">
      <Text variant="strong">Remove this customer&apos;s details</Text>
      <Text variant="caption">Tick only the bookings that belong to the person asking: two different people can have the same name or share a phone. Their name and phone are removed from the ticked bookings, with their notes. Amounts and dates stay. Not possible for a booking still ahead or with money open. Do not write the person&apos;s name anywhere in MatchSlot.</Text>
      <Text variant="label">Their bookings</Text>
      {offered.length === 0 ? <Text variant="secondary">No finished booking to remove details from.</Text> : offered.map((b) => {
        const on = picked.includes(b.booking_id);
        return (
          <Pressable key={b.booking_id} accessibilityRole="checkbox" accessibilityLabel={label(b)} accessibilityState={{ checked: on }} onPress={() => toggle(b.booking_id)} style={st.tick} testID={`remove-guest-booking-${b.booking_id}`}>
            <View style={[st.box2, on && st.on]}>{on ? <Text style={{ color: color.card }}>✓</Text> : null}</View>
            <Text style={{ flex: 1 }}>{label(b)}</Text>
          </Pressable>
        );
      })}
      <Text variant="label">How it was asked</Text>
      <View style={st.wrap}>{REMOVAL_REASONS.map(([k, t]) => <Chip key={k} role="radio" selected={reason === k} label={t} onPress={() => setReason(k)} />)}</View>
      <Text variant="label">How you checked who is asking</Text>
      <View style={{ gap: space.xs }}>{REMOVAL_IDENTITY.map(([k, t]) => <Chip key={k} role="radio" selected={identity === k} label={t} onPress={() => setIdentity(k)} testID={`remove-guest-identity-${k}`} />)}</View>
      <Text variant="caption">Don&apos;t write or keep an ID number: only how you checked is recorded.</Text>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={tr("I checked who is asking and these bookings are theirs")} accessibilityState={{ checked }} onPress={() => setChecked(!checked)} style={st.tick} testID="remove-guest-confirm">
        <View style={[st.box2, checked && st.on]}>{checked ? <Text style={{ color: color.card }}>✓</Text> : null}</View>
        <Text style={{ flex: 1 }}>I checked who is asking and these bookings are theirs</Text>
      </Pressable>
      {out ? <Text accessibilityRole="alert" style={{ color: color.danger }} testID="remove-guest-error">{out.text}</Text> : null}
      <Button variant="danger" label="Remove their details" busy={busy} disabled={!ready} onPress={send} testID="remove-guest-send" />
      <Button variant="quiet" label="Cancel" onPress={() => { setOpen(false); setPicked([]); setChecked(false); setIdentity(""); setOut(null); }} />
    </View>
  );
}

const st = StyleSheet.create({
  box: { gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, backgroundColor: color.card },
  tick: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  box2: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: color.cedarDeep, alignItems: "center", justifyContent: "center" },
  on: { backgroundColor: color.cedarDeep },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});

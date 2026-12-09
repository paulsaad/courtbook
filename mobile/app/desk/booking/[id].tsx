import { useEffect, useState } from "react";
import { requireClub } from "../../../components/desk/RequireClub";
import { Alert, Linking, Platform, ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../../../components/Text";
import { Button } from "../../../components/Button";
import { Chip } from "../../../components/Chip";
import { Loading } from "../../../components/StateView";
import { Card, SampleBanner, StatusChip, usd } from "../../../components/desk/ui";
import { deskKey, useDesk } from "../../../lib/desk/context";
import { offers } from "../../../lib/desk/access";
import { courtDay, hm } from "../../../lib/desk/calendar";
import { addDays, dateIn, dayKey, midnightIn, timeIn } from "../../../lib/desk/format";
import { friendlyError } from "../../../shared/types";
import { color, space } from "../../../lib/theme";

/**
 * One booking at the desk. Read through desk_bookings for its day (never the table) and club_booking_contacts (only
 * this club's own bookings). Actions are the website's functions: cancel (club_cancel_booking, saying who cancelled),
 * no-show (mark_no_show, only after the start), move (quote_move → move_booking_priced at the price shown, only if the
 * booking is still where this screen saw it), and record a desk payment (prototype). Every action asks first.
 */
const confirm = (title: string, body: string, yes: string, run: () => void) => {
  if (Platform.OS === "web") { if (globalThis.confirm?.(`${title}\n\n${body}`) ?? true) run(); return; }
  Alert.alert(title, body, [{ text: "Keep it", style: "cancel" }, { text: yes, style: "destructive", onPress: run }]);
};

function DeskBooking() {
  const d = useDesk();
  const router = useRouter();
  const qc = useQueryClient();
  const club = d.club!;
  const { id, start } = useLocalSearchParams<{ id: string; start?: string }>();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = info.data?.kind === "ok" ? info.data.value.club.timezone : "Asia/Beirut";
  const day = dayKey(start ? new Date(start) : new Date(), tz);
  const q = useQuery({ queryKey: deskKey(d, "day", day), enabled: info.data?.kind === "ok", queryFn: () => d.source.day(club.club_id, midnightIn(day, tz).toISOString(), midnightIn(addDays(day, 1), tz).toISOString()) });
  const b = q.data?.kind === "ok" ? q.data.value.bookings.find((x) => x.id === id) : undefined;
  const contact = useQuery({ queryKey: deskKey(d, "contact", id), enabled: !!b, queryFn: () => d.source.contacts(club.club_id, [id!]) });
  const pay = useQuery({ queryKey: deskKey(d, "pay", id), enabled: !!b, queryFn: () => d.source.paymentStates([id!]) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [moveTo, setMoveTo] = useState<number | null>(null);
  useEffect(() => { if (q.data?.kind === "error") d.onRefusal(q.data.message); }, [q.data]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (info.isLoading || q.isLoading) return <Loading label="Opening the booking" />;
  if (!b || info.data?.kind !== "ok") {
    return <View style={{ padding: space.lg, gap: space.sm }}><Text variant="heading">Booking not available</Text>
      <Text variant="secondary">It may have been moved or cancelled, or it isn't at a club you work at. The calendar shows what is saved now.</Text></View>;
  }
  const { club: cl, courts } = info.data.value;
  const court = courts.find((k) => k.id === b.court_id);
  const started = Date.parse(b.start_at) <= Date.now();
  const ended = Date.parse(b.end_at) <= Date.now();
  const live = b.status === "confirmed";
  const who = contact.data?.kind === "ok" ? contact.data.value[b.id] : undefined;
  const after = async (r: { kind: string; message?: string }, done: string) => {
    setBusy(false);
    if (r.kind === "ok") { setMsg(done); void qc.invalidateQueries({ queryKey: deskKey(d, "day") }); }
    else { setMsg(r.kind === "unavailable" ? "Not available on this server yet." : friendlyError(r.message)); d.onRefusal(r.message); }
  };
  const cancel = (clubCaused: boolean) => confirm("Cancel this booking?",
    `${court?.name} · ${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)}. ${clubCaused ? "The club cancelled: the player is told it was the club." : "The guest cancelled."} This can't be undone.`,
    "Cancel booking", async () => { setBusy(true); await after(await d.source.cancel(b.id, clubCaused), "Cancelled. The time is free again."); });
  const noShow = () => confirm("Mark as no-show?", "The guest did not come. The booking stays on record as a no-show.", "Mark no-show",
    async () => { setBusy(true); await after(await d.source.noShow(b.id), "Marked as no-show."); });

  const mins = (Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000;
  const nowMin = dayKey(new Date(), tz) === day ? Math.round((Date.now() - midnightIn(day, tz).getTime()) / 60_000) : -1;
  const free = court && q.data?.kind === "ok" ? courtDay(cl, court, q.data.value.bookings.filter((x) => x.id !== b.id), q.data.value.blocks, nowMin)
    .filter((c) => c.kind === "free" && !c.past).map((c) => c.start) : [];
  const fits = free.filter((s) => { for (let m = s; m < s + mins; m += cl.slot_minutes) if (!free.includes(m)) return false; return true; });
  const doMove = async () => {
    if (moveTo === null || !court) return;
    setBusy(true);
    const s0 = new Date(midnightIn(day, tz).getTime() + moveTo * 60_000).toISOString(), e0 = new Date(Date.parse(s0) + mins * 60_000).toISOString();
    const qm = await d.source.quoteMove(b.id, court.id, s0, e0);
    if (qm.kind !== "ok") { await after(qm, ""); return; }
    setBusy(false);
    confirm("Move this booking?", `To ${hm(moveTo)}–${hm(moveTo + mins)} on ${court.name}. Price ${qm.value.next === qm.value.current ? `stays ${usd(Math.round(qm.value.current * 100))}` : `changes from ${usd(Math.round(qm.value.current * 100))} to ${usd(Math.round(qm.value.next * 100))}`}.`,
      "Move", async () => { setBusy(true); await after(await d.source.move(b.id, court.id, s0, e0, qm.value.next, { court: b.court_id, start: b.start_at, end: b.end_at }), "Moved."); setMoving(false); });
  };

  const status = b.status === "cancelled" ? "cancelled" : b.status === "pending" ? "hold" : b.status === "no_show" ? "no_show" : ended ? "completed" : "confirmed";
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxxl }} testID="desk-booking">
      {d.useSample ? <SampleBanner /> : null}
      <Card>
        <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
          <StatusChip kind={status} />{b.source === "desk" ? <StatusChip kind="walk_in" /> : null}
        </View>
        <Text variant="score" style={{ fontSize: 28, lineHeight: 32 }}>{timeIn(b.start_at, tz)}–{timeIn(b.end_at, tz)}</Text>
        <Text variant="strong">{court?.name ?? "Court"} · {dateIn(b.start_at, tz)}</Text>
        <Text variant="body">{who?.name ?? b.guest_name ?? (b.player_id ? "App player" : "Guest")}</Text>
        {who?.phone ? <Text variant="label" style={{ color: color.cedarDeep }} accessibilityRole="link" onPress={() => void Linking.openURL(`tel:${who.phone!.replace(/\s/g, "")}`)}>Call {who.phone}</Text> : null}
        {b.price_usd !== null ? <Text variant="secondary">{usd(Math.round(b.price_usd * 100))} · {cl.payment_mode === "at_desk" ? "paid at the club" : "court at the club, fee in the app"}</Text> : null}
        {pay.data?.kind === "ok" && pay.data.value[b.id] && pay.data.value[b.id].status !== "none" ? <Text variant="secondary">Online payment: {pay.data.value[b.id].status}</Text> : null}
        {b.status === "pending" && b.hold_expires_at ? <Text variant="secondary">On hold until {timeIn(b.hold_expires_at, tz)} (waiting for the player's payment)</Text> : null}
      </Card>
      {msg ? <Card><Text variant="strong" accessibilityRole="alert">{msg}</Text></Card> : null}

      {live && offers(club.rank, "booking_actions") ? (
        <>
          {!ended ? <Button variant="secondary" label={moving ? "Close the move" : "Move to another time"} onPress={() => setMoving(!moving)} /> : null}
          {moving ? (
            <Card>
              <Text variant="strong">Same court, same length ({mins} min)</Text>
              {fits.length === 0 ? <Text variant="secondary">No other free time fits on this court today.</Text> : (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{fits.map((m) => <Chip key={m} label={hm(m)} selected={moveTo === m} onPress={() => setMoveTo(m)} role="radio" />)}</View>
              )}
              <Button label="Check price and move" disabled={moveTo === null} busy={busy} onPress={() => void doMove()} />
            </Card>
          ) : null}
          {offers(club.rank, "money_record") ? <Button variant="secondary" label="Record a payment at the desk" onPress={() => router.push({ pathname: "/desk/money", params: { booking: b.id, cents: String(Math.round((b.price_usd ?? 0) * 100)) } })} /> : null}
          {started && !ended ? <Button variant="secondary" label="Mark as no-show" busy={busy} onPress={noShow} /> : null}
          {!ended ? <Button variant="danger" label="Cancel: the guest cancelled" busy={busy} onPress={() => cancel(false)} /> : null}
          {!ended ? <Button variant="danger" label="Cancel: the club cancelled" busy={busy} onPress={() => cancel(true)} /> : null}
        </>
      ) : null}
    </ScrollView>
  );
}

export default requireClub(DeskBooking);

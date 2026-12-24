import { ltr } from "../../../lib/i18n";
import { ARRIVED_CANCEL_NOTE, ARRIVED_CANCEL_REASONS, arrivedCancelRefusal, cancelOffer } from "../../../lib/desk/cancelRule";
import { ClubReadFailed } from "../../../components/desk/ClubReadFailed";
import { useEffect, useRef, useState } from "react";
import { requireClub } from "../../../components/desk/RequireClub";
import { Alert, Linking, Platform, ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Crypto from "expo-crypto";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../../../components/Text";
import { Button } from "../../../components/Button";
import { Chip } from "../../../components/Chip";
import { Loading } from "../../../components/StateView";
import { Card, SampleBanner, StatusChip, usd } from "../../../components/desk/ui";
import { bookingState } from "../../../lib/desk/states";
import { useMinuteTick } from "../../../lib/days";
import { deskKey, useDesk } from "../../../lib/desk/context";
import { offers } from "../../../lib/desk/access";
import { courtDay, hm } from "../../../lib/desk/calendar";
import { addDays, atMinute, dateIn, dayKey, midnightIn, minuteOf, timeIn } from "../../../lib/desk/format";
import { checkInActions, deskErrorText } from "../../../lib/desk/checkIn";
import { BookingNotes } from "../../../components/desk/BookingNotes";
import { BookingMoney } from "../../../components/desk/BookingMoney";
import { BookingHistory } from "../../../components/desk/BookingHistory";
import { useLiveDay } from "../../../lib/desk/live";
import { ShortenPanel } from "../../../components/desk/ShortenPanel";
import { hoursFor } from "../../../lib/desk/calendar";
import { color, space } from "../../../lib/theme";

/**
 * One booking at the desk. Read through desk_bookings for its day (never the table) and club_booking_contacts (only
 * this club's own bookings). Actions are the website's functions: cancel (club_cancel_booking, saying who cancelled),
 * no-show (mark_no_show, only after the start), move (quote_move → move_booking_priced at the price shown, only if the
 * booking is still where this screen saw it), and take a payment at the desk (money screen, Main's record_reception_payment). Every action asks first.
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
  useMinuteTick();   // WS6: started/ended, the state chip and the check-in actions follow the clock while open
  const day = dayKey(start ? new Date(start) : new Date(), tz);
  const q = useQuery({ queryKey: deskKey(d, "day", day), enabled: info.data?.kind === "ok", queryFn: () => d.source.day(club.club_id, midnightIn(day, tz).toISOString(), midnightIn(addDays(day, 1), tz).toISOString()) });
  const b = q.data?.kind === "ok" ? q.data.value.bookings.find((x) => x.id === id) : undefined;
  const contact = useQuery({ queryKey: deskKey(d, "contact", id), enabled: !!b, queryFn: () => d.source.contacts(club.club_id, [id!]) });
  const pay = useQuery({ queryKey: deskKey(d, "pay", id), enabled: !!b, queryFn: () => d.source.paymentStates([id!]) });
  const marksQ = useQuery({ queryKey: deskKey(d, "marks", day), enabled: !!b, queryFn: () => d.source.marks(club.club_id, midnightIn(day, tz).toISOString(), midnightIn(addDays(day, 1), tz).toISOString()) });
  const hoursQ = useQuery({ queryKey: deskKey(d, "hours", day), enabled: !!b, queryFn: () => d.source.hoursOn(club.club_id, day, day), staleTime: 5 * 60_000 });
  // WS13: the booking follows changes made by other staff (the shared live check, as the calendar); a change this screen
  // did not make is announced, so nobody acts on what they saw before
  useLiveDay(d.source, club.club_id, midnightIn(day, tz).toISOString(), midnightIn(addDays(day, 1), tz).toISOString(),
    () => { void q.refetch(); void marksQ.refetch(); void qc.invalidateQueries({ queryKey: deskKey(d, "money", day) }); }, undefined, d.account ?? "sample", () => d.onRefusal("forbidden"));
  const sig = b ? `${b.status}|${b.court_id}|${b.start_at}|${b.end_at}|${b.price_usd}` : null;
  const lastSig = useRef(sig);
  const own = useRef(false);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  useEffect(() => {
    if (lastSig.current && sig && sig !== lastSig.current && !own.current) setChangedElsewhere(true);
    if (sig) { lastSig.current = sig; own.current = false; }
  }, [sig]);
  const [busy, setBusy] = useState(false);
  // draft 0146: one request id per screen, so a retry after a lost answer replays the same registration
  const lateReq = useRef<string>(Crypto.randomUUID());
  const [msg, setMsg] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [shortening, setShortening] = useState(false);
  const proposeReq = useRef<string>(Crypto.randomUUID());
  // G1 (24 Dec): one request id per reason on this screen, so a retry after a lost answer replays the same cancellation;
  // another reason gets its own id (the server refuses one id with two reasons: request_conflict)
  const arrivedReq = useRef(new Map<string, string>());
  const [arrivedCancel, setArrivedCancel] = useState(false);
  const [arrivedReason, setArrivedReason] = useState<string | null>(null);
  const proposalsQ = useQuery({ queryKey: deskKey(d, "proposals"), enabled: !!d.club, queryFn: () => d.source.deskProposals(d.club!.club_id) });
  const [moveTo, setMoveTo] = useState<number | null>(null);
  useEffect(() => { if (q.data?.kind === "error") d.onRefusal(q.data.message); }, [q.data]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (info.isLoading || q.isLoading) return <Loading label="Opening the booking" />;
  // C6: a read that failed (offline, server error) is said as such, with Try again; "not available" is kept for a
  // booking the server's answer really does not contain
  const failed = info.data && info.data.kind !== "ok" ? info.data : q.data && q.data.kind !== "ok" ? q.data : null;
  if (failed) return <ClubReadFailed what="this booking" read={failed} onRetry={async () => { const i = await info.refetch(); if (i.data?.kind === "ok") await q.refetch(); }} />;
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
    own.current = r.kind === "ok"; setChangedElsewhere(false);
    if (r.kind === "ok") { setMsg(done); void qc.invalidateQueries({ queryKey: deskKey(d, "day") }); void qc.invalidateQueries({ queryKey: deskKey(d, "marks") }); }
    else { setMsg(r.kind === "unavailable" ? "Not available on this server yet." : deskErrorText(r.message)); d.onRefusal(r.message); }
  };
  const cancel = (clubCaused: boolean) => confirm("Cancel this booking?",
    `${court?.name} · ${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)}. ${clubCaused ? "The club cancelled: the player is told it was the club." : "The guest cancelled."} This can't be undone.`,
    "Cancel booking", async () => { setBusy(true); await after(await d.source.cancel(b.id, clubCaused), "Cancelled. The time is free again."); });
  const noShow = () => confirm("Mark as no-show?", "The guest did not come. The booking stays on record as a no-show.", "Mark no-show",
    async () => { setBusy(true); await after(await d.source.noShow(b.id), "Marked as no-show."); });

  const mark = marksQ.data?.kind === "ok" ? marksQ.data.value.find((m) => m.booking_id === b.id) : undefined;
  const myProposals = proposalsQ.data?.kind === "ok" ? proposalsQ.data.value.filter((x) => x.booking_id === b.id) : [];
  const openProposal = myProposals.find((x) => x.status === "open" && Date.parse(x.expires_at) > Date.now()) ?? null;
  const lastProposal = openProposal ?? myProposals.sort((x, y) => (y.proposed_at ?? "").localeCompare(x.proposed_at ?? ""))[0] ?? null;
  const ci = checkInActions(b, mark, dayKey(new Date(), tz) === day, Date.now());
  const cancelRule = cancelOffer(ended, ci.arrivedAt, club.rank);
  const cancelArrived = (reason: string) => {
    const label = ARRIVED_CANCEL_REASONS.find((r) => r.code === reason)?.label ?? reason;
    confirm("Cancel after check-in?",
      `${court?.name} · ${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)}. Reason: ${label}. The customer then owes nothing, and anything they paid is owed back (the owner hands it back). This can't be undone.`,
      "Confirm cancellation", async () => {
        setBusy(true);
        let req = arrivedReq.current.get(reason);
        if (!req) { req = Crypto.randomUUID(); arrivedReq.current.set(reason, req); }
        const r = await d.source.cancelAfterArrival(b.id, reason, req);
        if (r.kind === "ok") {
          setArrivedCancel(false);
          const due = r.value.refund_due_cents;
          await after({ kind: "ok" }, due && due > 0
            ? `Cancelled after check-in. The time is free again. Owed back to the customer: ${usd(due)} (the owner hands it back).`
            : "Cancelled after check-in. The time is free again.");
          return;
        }
        const words = r.kind === "error" ? arrivedCancelRefusal(r.message) : null;
        if (words) { setBusy(false); own.current = false; setMsg(words); d.onRefusal(r.kind === "error" ? r.message : undefined); void qc.invalidateQueries({ queryKey: deskKey(d, "day") }); void qc.invalidateQueries({ queryKey: deskKey(d, "marks") }); }
        else await after(r, "");
      });
  };
  const doArrive = async () => {
    setBusy(true);
    if (!ci.late) { await after(await d.source.arrive(b.id), "Marked as arrived."); return; }
    const r = await d.source.lateArrival(b.id, lateReq.current);
    if (r.kind === "ok") {
      await after({ kind: "ok", value: true, origin: r.origin } as never,
        `${r.value.was_no_show ? "No-show reversed; arrival" : "Late arrival"} registered at ${timeIn(r.value.arrived_at, tz)}${r.value.late_minutes ? ` (${r.value.late_minutes} min after the start)` : ""}. No payment was recorded.`);
    } else await after(r as never, "");
  };
  // Paul, 10 Dec: a late arrival can be registered the same club day, after the time ended (or after a same-day
  // no-show). It records presence only, with the registration time and who registered it; money is untouched.
  const arrive = () => ci.late
    ? confirm(b.status === "no_show" ? "Register the arrival and reverse the no-show?" : "Register a late arrival?",
        `${b.status === "no_show" ? "The booking was marked a no-show. " : `The booking ended at ${timeIn(b.end_at, tz)}. `}This records that the guest came, registered now by you. It does not record any payment and does not change what is owed.`,
        b.status === "no_show" ? "Register arrival" : "Register late arrival", doArrive)
    : void doArrive();
  const undoArrive = () => confirm("Undo the arrival?", "The booking goes back to not arrived.", "Undo arrival",
    async () => { setBusy(true); await after(await d.source.undoArrive(b.id), "Arrival undone."); });
  const undoNoShow = () => confirm("Undo the no-show?", "The booking goes back to confirmed.", "Undo no-show",
    async () => { setBusy(true); await after(await d.source.undoNoShow(b.id), "No-show undone."); });
  const hours = hoursQ.data?.kind === "ok" ? hoursFor(hoursQ.data.value, day) : null;
  const mins = (Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000;
  const nowMin = dayKey(new Date(), tz) === day ? minuteOf(Date.now(), day, tz) : -1;
  const free = court && q.data?.kind === "ok" ? courtDay(cl, court, q.data.value.bookings.filter((x) => x.id !== b.id), q.data.value.blocks, nowMin, hours)
    .filter((c) => c.kind === "free" && !c.past).map((c) => c.start) : [];
  const fits = free.filter((s) => { for (let m = s; m < s + mins; m += cl.slot_minutes) if (!free.includes(m)) return false; return true; });
  const doMove = async () => {
    if (moveTo === null || !court) return;
    setBusy(true);
    const s0 = atMinute(day, moveTo, tz).toISOString(), e0 = new Date(Date.parse(s0) + mins * 60_000).toISOString();
    const qm = await d.source.quoteMove(b.id, court.id, s0, e0);
    if (qm.kind !== "ok") { await after(qm, ""); return; }
    setBusy(false);
    confirm("Move this booking?", `To ${hm(moveTo)}–${hm(moveTo + mins)} on ${court.name}. Price ${qm.value.next === qm.value.current ? `stays ${usd(Math.round(qm.value.current * 100))}` : `changes from ${usd(Math.round(qm.value.current * 100))} to ${usd(Math.round(qm.value.next * 100))}`}.`,
      "Move", async () => { setBusy(true); await after(await d.source.move(b.id, court.id, s0, e0, qm.value.next, { court: b.court_id, start: b.start_at, end: b.end_at }), "Moved."); setMoving(false); });
  };

  // draft 0149: the player is asked; nothing moves until they accept (the server moves it then, or fails cleanly)
  const doPropose = async () => {
    if (moveTo === null || !court) return;
    setBusy(true);
    const s0 = atMinute(day, moveTo, tz).toISOString(), e0 = new Date(Date.parse(s0) + mins * 60_000).toISOString();
    const qm = await d.source.quoteMove(b.id, court.id, s0, e0);
    if (qm.kind !== "ok") { await after(qm, ""); return; }
    setBusy(false);
    confirm("Propose this time to the player?", `${hm(moveTo)}–${hm(moveTo + mins)} on ${court.name}, ${usd(Math.round(qm.value.next * 100))}. The booking stays as it is until the player accepts; the time is not held. Open 24 hours at most, never past the start.`,
      "Send proposal", async () => {
        setBusy(true);
        await after(await d.source.proposeReschedule({ booking: b.id, court: court.id, start: s0, end: e0, expectedPrice: qm.value.next, seen: { court: b.court_id, start: b.start_at, end: b.end_at }, validMinutes: null, requestId: proposeReq.current }), "Proposal sent. The player sees it on the booking in the app.");
        proposeReq.current = Crypto.randomUUID(); setMoving(false); void qc.invalidateQueries({ queryKey: deskKey(d, "proposals") });
      });
  };
  const withdrawProposal = (id: string) => confirm("Withdraw the proposal?", "The player can no longer accept it. The booking is unchanged.", "Withdraw",
    async () => { setBusy(true); await after(await d.source.withdrawReschedule(id), "Proposal withdrawn."); void qc.invalidateQueries({ queryKey: deskKey(d, "proposals") }); });
  const status = bookingState(b, mark, Date.now());   // review 10 Dec: the same words as the calendar (lib/desk/states.ts)
  return (
    <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxxl }} testID="desk-booking">
      {d.useSample ? <SampleBanner /> : null}
      <Card>
        <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
          <StatusChip kind={status} />{b.source === "desk" ? <StatusChip kind="walk_in" /> : null}
        </View>
        <Text variant="score" style={{ fontSize: 28, lineHeight: 32 }}>{timeIn(b.start_at, tz)}–{timeIn(b.end_at, tz)}</Text>
        <Text variant="strong">{court?.name ?? "Court"} · {dateIn(b.start_at, tz)}</Text>
        <Text variant="body">{who?.name ?? b.guest_name ?? (b.player_id ? "App player" : "Guest")}</Text>
        {who?.phone ? <Text variant="label" style={{ color: color.cedarDeep }} accessibilityRole="link" onPress={() => void Linking.openURL(`tel:${who.phone!.replace(/\s/g, "")}`)}>Call {ltr(who.phone)}</Text> : null}
        {b.price_usd !== null ? <Text variant="secondary">Price {usd(Math.round(b.price_usd * 100))} · {cl.payment_mode === "at_desk" ? "payable at the club" : "court payable at the club, fee in the app"} · what was collected is under Money</Text> : null}
        {pay.data?.kind === "ok" && pay.data.value[b.id] && pay.data.value[b.id].status !== "none" ? <Text variant="secondary">Online payment: {pay.data.value[b.id].status}</Text> : null}
        {ci.arrivedAt ? <Text variant="label" style={{ color: color.cedarDeep }}>✓ Arrival registered at {timeIn(ci.arrivedAt, tz)}{mark?.arrived_by_name ? ` by ${mark.arrived_by_name}` : ""}{Date.parse(ci.arrivedAt) >= Date.parse(b.end_at) ? " (after the booking ended)" : ""}</Text> : null}
        {b.status === "pending" && b.hold_expires_at ? <Text variant="secondary">On hold until {timeIn(b.hold_expires_at, tz)} (waiting for the player's payment)</Text> : null}
      </Card>
      {changedElsewhere ? <Card><Text variant="strong" accessibilityRole="alert" style={{ color: color.danger }}>Someone else changed this booking. It is shown as it is now: check it before you act.</Text></Card> : null}
      {msg ? <Card><Text variant="strong" accessibilityRole="alert">{msg}</Text></Card> : null}
      {lastProposal ? (
        <Card>
          <Text variant="strong">Proposal to the player: {openProposal ? "waiting for the player" : lastProposal.status === "accepted" ? "accepted (the booking moved)" : lastProposal.status === "failed" ? `failed (${lastProposal.failure ?? "unknown"}); the booking stayed` : `${lastProposal.status}; the booking stayed`}</Text>
          <Text variant="secondary">{dateIn(lastProposal.to_start, tz)} · {timeIn(lastProposal.to_start, tz)}–{timeIn(lastProposal.to_end, tz)} · {usd(Math.round(lastProposal.price * 100))}{lastProposal.proposed_by_name ? ` · by ${lastProposal.proposed_by_name}` : ""}</Text>
          {openProposal ? <Text variant="caption">Open until {dateIn(openProposal.expires_at, tz)} {timeIn(openProposal.expires_at, tz)}</Text> : null}
          {openProposal && offers(club.rank, "booking_actions") ? <Button variant="secondary" label="Withdraw the proposal" busy={busy} onPress={() => withdrawProposal(openProposal.proposal_id)} /> : null}
        </Card>
      ) : null}
      <BookingMoney bookingId={b.id} day={day} tz={tz} />
      <BookingHistory bookingId={b.id} tz={tz} />
      <BookingNotes bookingId={b.id} tz={tz} />

      {live && offers(club.rank, "booking_actions") ? (
        <>
          {!ended ? <Button variant="secondary" label={moving ? "Close the move" : "Move to another time"} onPress={() => setMoving(!moving)} /> : null}
          {!ended && b.status === "confirmed" ? <Button variant="secondary" label={shortening ? "Close shortening" : "Shorten the booking"} onPress={() => setShortening(!shortening)} /> : null}
          {shortening && !ended && b.status === "confirmed" ? <ShortenPanel b={b} grid={cl.slot_minutes} minMinutes={cl.min_booking_minutes} tz={tz}
            onDone={(m) => { setShortening(false); setMsg(m); void qc.invalidateQueries({ queryKey: deskKey(d, "day") }); }} /> : null}
          {moving ? (
            <Card>
              <Text variant="strong">Same court, same length ({mins} min)</Text>
              {fits.length === 0 ? <Text variant="secondary">No other free time fits on this court today.</Text> : (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{fits.map((m) => <Chip key={m} label={hm(m)} selected={moveTo === m} onPress={() => setMoveTo(m)} role="radio" />)}</View>
              )}
              <Button label="Check price and move" disabled={moveTo === null} busy={busy} onPress={() => void doMove()} />
              {b.player_id ? <Button variant="secondary" label="Propose this time to the player instead" disabled={moveTo === null || !!openProposal} busy={busy} onPress={() => void doPropose()} /> : null}
              {b.player_id ? <Text variant="caption">A proposal changes nothing until the player accepts in the app, and doesn't hold the time. One open proposal per booking.</Text> : null}
            </Card>
          ) : null}
          {offers(club.rank, "money_record") ? <Button variant="secondary" label="Record a payment at the desk" onPress={() => router.push({ pathname: "/desk/money", params: { booking: b.id, day } })} /> : null}
          {ci.arrive ? <Button label={ci.late ? (b.status === "no_show" ? "Register arrival (reverses the no-show)" : "Register late arrival") : "Mark as arrived"} busy={busy} onPress={() => void arrive()} /> : null}
          {ci.undoArrive ? <Button variant="secondary" label="Undo arrival" busy={busy} onPress={undoArrive} /> : null}
          {ci.noShow ? <Button variant="secondary" label="Mark as no-show" busy={busy} onPress={noShow} /> : null}
          {/* E3 (12 Dec): a checked-in booking has no ordinary cancellation (lib/desk/cancelRule.ts) */}
          {cancelRule.kind === "ordinary" ? <Button variant="danger" label="Cancel: the guest cancelled" busy={busy} onPress={() => cancel(false)} /> : null}
          {cancelRule.kind === "ordinary" ? <Button variant="danger" label="Cancel: the club cancelled" busy={busy} onPress={() => cancel(true)} /> : null}
          {cancelRule.kind === "checked_in" ? <Text variant="secondary" testID="desk-cancel-checked-in">{cancelRule.note}</Text> : null}
          {cancelRule.kind === "after_arrival" ? <Button variant="danger" label={arrivedCancel ? "Close: keep the booking" : "Cancel after check-in…"} busy={busy} onPress={() => { setArrivedCancel(!arrivedCancel); setArrivedReason(null); }} testID="desk-cancel-arrived" /> : null}
          {cancelRule.kind === "after_arrival" && arrivedCancel ? (
            <Card>
              <Text variant="secondary">{ARRIVED_CANCEL_NOTE}</Text>
              <Text variant="strong">Reason</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityRole="radiogroup">
                {ARRIVED_CANCEL_REASONS.map((r) => <Chip key={r.code} label={r.label} selected={arrivedReason === r.code} onPress={() => setArrivedReason(r.code)} role="radio" testID={`arrived-reason-${r.code}`} />)}
              </View>
              <Button variant="danger" label="Confirm cancellation" disabled={!arrivedReason} busy={busy} onPress={() => arrivedReason && cancelArrived(arrivedReason)} testID="desk-cancel-arrived-confirm" />
            </Card>
          ) : null}
        </>
      ) : null}
      {ci.undoNoShow && offers(club.rank, "booking_actions") ? <Button variant="secondary" label="Undo no-show" busy={busy} onPress={undoNoShow} /> : null}
    </ScrollView>
  );
}

export default requireClub(DeskBooking);

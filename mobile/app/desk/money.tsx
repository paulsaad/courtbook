import { useEffect, useRef, useState } from "react";
import { requireClub } from "../../components/desk/RequireClub";
import { Alert, Platform, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, NotYet, SampleBanner, SectionTitle, Stat, StatusChip, usd } from "../../components/desk/ui";
import { deskKey, deskKV, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { dayKey, timeIn } from "../../lib/desk/format";
import { checkPending, parseCents, pendingPayments, recordPayment, type PaymentOutcome, type PendingPayment } from "../../lib/desk/payments";
import { usePullRefresh } from "../../lib/pullRefresh";
import type { Read } from "../../lib/desk/source";
import type { CashSession, Method, MoneyRow } from "../../lib/desk/types";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * Money at the desk (Main's draft 0141/0142 contract, the same calls as the website's /staff/<slug>/money):
 *  - the day's bookings with what each owes, has paid and still owes (club_money_day) — the server's figures, never
 *    added up or worked out on the phone;
 *  - my cash drawer (my_cash_session, open_cash_session, close_cash_session: the server says the difference);
 *  - recording a cash or card payment for one booking (record_reception_payment), through lib/desk/payments.ts: the
 *    request id is made when the sheet opens, written to secure storage before it is sent, and an unconfirmed payment
 *    locks its booking until it is checked with the same id (so a lost answer can never become a second payment);
 *  - the day's totals for managers and owners (club_period_report for one club day, one row: nothing is summed here).
 * After every change the screen re-reads the server (Main's rule 3). Nothing here charges a card or starts an online
 * payment; online payments stay off.
 */
const input = { minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 18, color: color.ink } as const;

const ask = (title: string, body: string, yes: string, run: () => void) => {
  if (Platform.OS === "web") { if (globalThis.confirm?.(`${title}\n\n${body}`) ?? true) run(); return; }
  Alert.alert(title, body, [{ text: "Cancel", style: "cancel" }, { text: yes, onPress: run }]);
};

function Money() {
  const d = useDesk();
  const qc = useQueryClient();
  const club = d.club!;
  const scope = d.scope!;
  const tz = club.timezone;
  const params = useLocalSearchParams<{ booking?: string; day?: string }>();
  const [selected, setSelected] = useState<string | null>(params.booking ?? null);
  const today = dayKey(new Date(), tz);
  // a booking of another day opens that club day's list (the server's day, in the club's time zone)
  const day = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : today;
  const rows = useQuery({ queryKey: deskKey(d, "money", day), queryFn: () => d.source.moneyDay(club.club_id, day) });
  const drawer = useQuery({ queryKey: deskKey(d, "drawer"), queryFn: () => d.source.cashSession(club.club_id) });
  const totals = useQuery({ queryKey: deskKey(d, "period", today, today), enabled: offers(club.rank, "money_totals"), queryFn: () => d.source.period(club.club_id, today, today) });
  const pend = useQuery({ queryKey: deskKey(d, "payments-pending"), queryFn: () => pendingPayments(deskKV, scope), gcTime: 0 });
  const reread = () => { void qc.invalidateQueries({ queryKey: deskKey(d) }); void pend.refetch(); };
  const pull = usePullRefresh(() => [rows.refetch(), drawer.refetch(), totals.refetch(), pend.refetch()]);
  const refusal = [rows.data, drawer.data].find((r) => r?.kind === "error") as { message: string } | undefined;
  useEffect(() => { if (refusal) d.onRefusal(refusal.message); }, [refusal?.message]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!offers(club.rank, "money_record")) return <View style={{ padding: space.lg }}><Text>Not available for your role.</Text></View>;
  const list = rows.data?.kind === "ok" ? rows.data.value : [];
  const pending = pend.data ?? [];
  const row = selected ? list.find((r) => r.booking_id === selected) : undefined;
  const t = totals.data?.kind === "ok" ? totals.data.value[0] : undefined;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-money"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      {d.useSample ? <SampleBanner /> : null}

      {pending.length > 0 ? (
        <Card style={{ backgroundColor: color.warnSoft, borderColor: color.warnInk }}>
          <Text variant="strong" accessibilityRole="header" style={{ color: color.warnInk }}>{pending.length === 1 ? "1 payment not confirmed" : `${pending.length} payments not confirmed`}</Text>
          <Text variant="secondary">The answer was lost, so it may or may not be recorded. Check it before taking another payment for that booking: checking sends the same payment again, and the server records it only once.</Text>
          {pending.map((p) => <PendingLine key={p.id} p={p} row={list.find((r) => r.booking_id === p.booking)} tz={tz} scope={scope} onChanged={reread} />)}
        </Card>
      ) : null}

      {row ? <PaySheet key={`${scope}|${row.booking_id}`} row={row} pending={pending.find((p) => p.booking === row.booking_id) ?? null} tz={tz} scope={scope} onClose={() => setSelected(null)} onChanged={reread} />
        : selected && rows.data?.kind === "ok" ? <NotYet title="That booking is not on this day's list" body="It may have moved or been cancelled. Open it again from the calendar." /> : null}

      <Drawer state={drawer.data} onChanged={reread} />

      {offers(club.rank, "money_totals") ? (
        <>
          <SectionTitle>{`Today, ${today.slice(8)}/${today.slice(5, 7)}`}</SectionTitle>
          {totals.isLoading ? <Loading /> : totals.data?.kind === "unavailable" ? <NotYet title="Day totals not available on this server" body="They come from Main's club_period_report (draft 0141), not deployed here." /> : t ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              <Stat label="Cash received" figure={{ value: t.cash_received_cents }} format={usd} />
              <Stat label="Card received" figure={{ value: t.card_received_cents }} format={usd} />
              <Stat label="Earned today" figure={{ value: t.earned_cents }} format={usd} note="court price of what was played" />
              <Stat label="Still owed for today" figure={{ value: t.outstanding_cents }} format={usd} />
              {t.reserved_future_cents ? <Stat label="Booked for later today" figure={{ value: t.reserved_future_cents }} format={usd} note="not earned yet" /> : null}
            </View>
          ) : <Text variant="secondary">Couldn't read today's totals. Pull to refresh.</Text>}
        </>
      ) : null}

      <SectionTitle>{day === today ? "Today's bookings" : `Bookings of ${day.slice(8)}/${day.slice(5, 7)}`}</SectionTitle>
      {rows.isLoading ? <Loading /> : rows.data?.kind === "unavailable" ? (
        <NotYet title="Desk money not available on this server" body="Recording money arrives with Main's club money functions (draft 0141), not deployed here. Nothing is recorded or added up on the phone." />
      ) : rows.data?.kind === "ok" ? (
        list.length === 0 ? <Card><Text variant="secondary">No bookings on this day.</Text></Card> : (
          <Card style={{ padding: 0 }}>
            {list.map((r, i) => <MoneyLine key={r.booking_id} r={r} tz={tz} last={i === list.length - 1} unconfirmed={pending.some((p) => p.booking === r.booking_id)} onPress={() => setSelected(r.booking_id)} />)}
          </Card>
        )
      ) : <NotYet title="Couldn't read today's money" body="Pull down to try again." />}
    </ScrollView>
  );
}

function MoneyLine({ r, tz, last, unconfirmed, onPress }: { r: MoneyRow; tz: string; last: boolean; unconfirmed: boolean; onPress: () => void }) {
  const state = r.paid_online ? "Paid online" : r.outstanding_cents > 0 ? `Owes ${usd(r.outstanding_cents)}` : r.due_cents > 0 ? "Paid" : "Nothing owed";
  const can = !r.paid_online && r.outstanding_cents > 0;
  return (
    <View style={{ padding: space.md, gap: 4, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.line }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
        <Text variant="strong" numberOfLines={1} style={{ flex: 1 }}>{timeIn(r.start_at, tz)} · {r.court}</Text>
        <Text variant="strong" style={{ color: r.outstanding_cents > 0 ? color.warnInk : color.cedarDeep }}>{state}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" }}>
        <Text variant="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>{r.customer ?? "Booking"}</Text>
        {r.status === "cancelled" ? <StatusChip kind="cancelled" /> : r.status === "no_show" ? <StatusChip kind="no_show" /> : null}
        {unconfirmed ? <Text variant="caption" style={{ color: color.warnInk }}>! payment not confirmed</Text> : null}
      </View>
      <Text variant="caption">Owes {usd(r.due_cents)} · paid {usd(r.paid_cents)}{r.refunded_cents ? ` · refunded ${usd(r.refunded_cents)}` : ""}</Text>
      {can || unconfirmed ? <Button variant="secondary" label={unconfirmed ? "Check the unconfirmed payment" : "Take a payment"} onPress={onPress} testID={`pay-${r.booking_id}`} /> : null}
    </View>
  );
}

/** An unconfirmed payment, checkable from here even when its booking is not on today's list. */
function PendingLine({ p, row, tz, scope, onChanged }: { p: PendingPayment; row?: MoneyRow; tz: string; scope: string; onChanged: () => void }) {
  const d = useDesk();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const inflight = useRef(false);
  const check = async () => {
    if (inflight.current) return;
    inflight.current = true; setBusy(true);
    try {
      const o = await checkPending(deskKV, scope, p, (b, c, m, id) => d.source.recordPayment(b, c, m, id));
      setSaid(o.kind === "recorded" ? (o.replayed ? `It was recorded the first time (not twice). Still owed: ${usd(o.outstanding_cents)}.` : `Recorded now. Still owed: ${usd(o.outstanding_cents)}.`)
        : o.kind === "refused" ? o.text : o.kind === "uncertain" ? o.text : null);
      onChanged();
    } finally { inflight.current = false; setBusy(false); }
  };
  return (
    <View style={{ gap: 4 }}>
      <Text variant="body">{usd(p.cents)} {p.method} · {row ? `${timeIn(row.start_at, tz)} ${row.court}, ${row.customer ?? "booking"}` : "a booking not on today's list"} · sent {timeIn(new Date(p.at).toISOString(), tz)}</Text>
      {said ? <Text variant="strong" accessibilityRole="alert">{said}</Text> : null}
      <Button variant="secondary" label="Check it" busy={busy} onPress={() => void check()} testID={`pending-${p.booking}`} />
    </View>
  );
}

/** The payment sheet for one booking. Its request id is made here, once, when the sheet opens. */
function PaySheet({ row, pending, tz, scope, onClose, onChanged }: { row: MoneyRow; pending: PendingPayment | null; tz: string; scope: string; onClose: () => void; onChanged: () => void }) {
  const d = useDesk();
  const [draft, setDraft] = useState(() => Crypto.randomUUID());
  const [method, setMethod] = useState<Method>("cash");
  const [amount, setAmount] = useState(row.outstanding_cents > 0 ? (row.outstanding_cents / 100).toFixed(2) : "");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const inflight = useRef(false);
  const cents = parseCents(amount);
  const send = (booking: string, c: number, m: Method, id: string) => d.source.recordPayment(booking, c, m, id);

  const show = (o: PaymentOutcome, c: number, m: Method) => {
    if (o.kind === "recorded") {
      setSaid({ ok: true, text: o.replayed ? `Already recorded: ${usd(c)} ${m}. It was not recorded twice. Still owed: ${usd(o.outstanding_cents)}.` : `Recorded ${usd(c)} ${m}. Still owed: ${usd(o.outstanding_cents)}.` });
      setDraft(Crypto.randomUUID());                     // a further (partial) payment is a new request
      setAmount(o.outstanding_cents > 0 ? (o.outstanding_cents / 100).toFixed(2) : "");
    } else if (o.kind === "refused") {
      setSaid({ ok: false, text: o.text });
      setDraft(Crypto.randomUUID());
    } else if (o.kind === "uncertain") setSaid({ ok: false, text: o.text });
    else setSaid({ ok: false, text: `A payment of ${usd(o.pending.cents)} ${o.pending.method} for this booking is not confirmed yet. Check it first.` });
    onChanged();
  };
  const run = async (work: () => Promise<PaymentOutcome>, c: number, m: Method) => {
    if (inflight.current) return;
    inflight.current = true; setBusy(true); setSaid(null);
    try { show(await work(), c, m); } finally { inflight.current = false; setBusy(false); }
  };

  return (
    <Card style={{ borderColor: color.cedar }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text variant="strong" accessibilityRole="header" style={{ flex: 1 }}>{timeIn(row.start_at, tz)}–{timeIn(row.end_at, tz)} · {row.court}</Text>
        <Button variant="quiet" label="Close" onPress={onClose} />
      </View>
      <Text variant="secondary">{row.customer ?? "Booking"} · owes {usd(row.due_cents)}, paid {usd(row.paid_cents)}, still owed {usd(row.outstanding_cents)}</Text>
      {pending ? (
        <>
          <Text variant="strong" style={{ color: color.warnInk }}>Not confirmed: {usd(pending.cents)} {pending.method}, sent {timeIn(new Date(pending.at).toISOString(), tz)}</Text>
          <Text variant="secondary">Checking sends exactly this payment again. If it was recorded the first time, the server says so and records nothing new; if it never arrived, it is recorded now. No other payment can be taken for this booking until it is checked.</Text>
          {said ? <Text variant="strong" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text> : null}
          <Button label="Check it" busy={busy} onPress={() => void run(() => checkPending(deskKV, scope, pending, send), pending.cents, pending.method)} testID="money-check" />
        </>
      ) : row.paid_online ? <Text variant="body">Paid online. Nothing is taken at the desk.</Text> : (
        <>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Chip label="Cash" selected={method === "cash"} onPress={() => setMethod("cash")} role="radio" />
            <Chip label="Card" selected={method === "card"} onPress={() => setMethod("card")} role="radio" />
          </View>
          <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount in US dollars" placeholder="Amount, e.g. 40.00" style={input} placeholderTextColor={color.muted} editable={!busy} />
          {amount && cents === null ? <Text variant="caption" style={{ color: color.danger }}>Enter dollars and cents, e.g. 40 or 40.50.</Text> : null}
          <Text variant="caption">{method === "card" ? "Card: take it on the club's own card machine first. MatchSlot never charges a card." : "Cash goes into your open drawer."}</Text>
          {said ? <Text variant="strong" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text> : null}
          <Button label={cents ? `Record ${usd(cents)} ${method}` : "Record"} disabled={!cents || row.outstanding_cents <= 0} busy={busy} testID="money-record"
            onPress={() => cents && void run(() => recordPayment(deskKV, scope, { booking: row.booking_id, cents, method }, draft, send), cents, method)} />
        </>
      )}
    </Card>
  );
}

/** My cash drawer at this club. Expected cash and the difference are the server's (close_cash_session answers it). */
function Drawer({ state, onChanged }: { state: Read<CashSession | null> | undefined; onChanged: () => void }) {
  const d = useDesk();
  const club = d.club!;
  const [float, setFloat] = useState("0");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  if (!state) return <Loading />;
  if (state.kind === "unavailable") return null;
  if (state.kind === "error") return <Text variant="secondary">Couldn't read your cash drawer. Pull to refresh.</Text>;
  const s = state.value;
  const open = async () => {
    const c = float.trim() === "0" || float.trim() === "" ? 0 : parseCents(float);
    if (c === null) { setSaid({ ok: false, text: "Enter the float in dollars, e.g. 50." }); return; }
    setBusy(true);
    const r = await d.source.openCash(club.club_id, c);
    setBusy(false);
    setSaid(r.kind === "ok" ? { ok: true, text: "Drawer open." } : { ok: false, text: r.kind === "error" && r.message.includes("session_already_open") ? "Your drawer is already open." : "Couldn't open the drawer. Nothing changed." });
    onChanged();
  };
  const close = () => {
    const c = counted.trim() === "0" ? 0 : parseCents(counted);
    if (c === null || !s) { setSaid({ ok: false, text: "Enter the cash you counted, e.g. 140.00." }); return; }
    ask("Close your drawer?", `Counted ${usd(c)}. After closing, no more cash can go into this drawer.`, "Close drawer", async () => {
      setBusy(true);
      const r = await d.source.closeCash(s.session_id, c, note);
      setBusy(false);
      if (r.kind === "ok") setSaid({ ok: r.value === 0, text: r.value === 0 ? "Drawer closed. The count matches." : `Drawer closed. Difference: ${r.value > 0 ? "+" : "−"}${usd(Math.abs(r.value))} (counted minus expected).` });
      else setSaid({ ok: false, text: r.kind === "error" && r.message.includes("note_required") ? "The count does not match what the server expects. Write a short note explaining the difference." : "Couldn't close the drawer. Nothing changed." });
      onChanged();
    });
  };
  return (
    <Card>
      <Text variant="strong" accessibilityRole="header">My cash drawer</Text>
      {s ? (
        <>
          <Text variant="secondary">Open since {timeIn(s.opened_at, club.timezone)} · float {usd(s.float_cents)} · cash recorded into it {usd(s.cash_in_cents)}</Text>
          <TextInput value={counted} onChangeText={setCounted} keyboardType="decimal-pad" accessibilityLabel="Cash counted in the drawer, in US dollars" placeholder="Cash counted, e.g. 140.00" style={input} placeholderTextColor={color.muted} />
          <TextInput value={note} onChangeText={setNote} accessibilityLabel="Note if the count differs" placeholder="Note (needed if the count differs)" style={[input, { fontSize: 16 }]} placeholderTextColor={color.muted} />
          <Button variant="secondary" label="Close my drawer" busy={busy} onPress={close} testID="drawer-close" />
        </>
      ) : (
        <>
          <Text variant="secondary">Closed. Cash payments need your drawer open; card payments don't.</Text>
          <TextInput value={float} onChangeText={setFloat} keyboardType="decimal-pad" accessibilityLabel="Starting float in US dollars" placeholder="Float, e.g. 50" style={input} placeholderTextColor={color.muted} />
          <Button variant="secondary" label="Open my drawer" busy={busy} onPress={() => void open()} testID="drawer-open" />
        </>
      )}
      {said ? <Text variant="strong" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text> : null}
    </Card>
  );
}

export default requireClub(Money);

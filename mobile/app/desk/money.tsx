import { tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useEffect, useRef, useState } from "react";
import { useToday } from "../../lib/days";
import { requireClub } from "../../components/desk/RequireClub";
import { RefreshControl, ScrollView, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Text } from "../../components/Text";
import { PERMANENT_TEXT } from "../../lib/desk/history";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, NotYet, SampleBanner, SectionTitle, Stat, StatusChip, usd } from "../../components/desk/ui";
import { deskKey, paymentKV, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { dayKey, timeIn } from "../../lib/desk/format";
import { checkPending, clearDamagedRecords, parseCents, pendingPayments, recordPayment, type PaymentOutcome, type PendingPayment } from "../../lib/desk/payments";
import { drawerAfterUncertain, isDecided } from "../../lib/desk/drawer";
import { usePullRefresh } from "../../lib/pullRefresh";
import type { Read } from "../../lib/desk/source";
import type { CashSession, Method, MoneyRow } from "../../lib/desk/types";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * Money at the desk (Main's draft 0141/0142 contract, the same calls as the website's /staff/<slug>/money):
 *  - the day's bookings with what each owes, has paid and still owes (club_money_day): the server's figures;
 *  - my cash drawer (my_cash_session, open_cash_session, close_cash_session; the server says the difference);
 *  - taking a cash or card payment for one booking (record_reception_payment) through lib/desk/payments.ts;
 *  - the day's totals for managers and owners (club_period_report for one club day: one row, nothing summed here).
 *
 * Recovery, shown once per payment: an unconfirmed payment appears in ONE place with ONE "Check": in the open payment
 * sheet when that booking is open, otherwise in the "Not confirmed" list at the top. While this phone's payment
 * records cannot be read with certainty, no payment can be taken here at all (fail closed).
 *
 * The lock is this phone's, for this account: other receptionists, phones and the website are held only by the
 * database's own rules (one entry per request id; never more than owed).
 */
const input = { minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 18, color: color.ink } as const;
type Said = { ok: boolean; text: string } | null;

function Money() {
  const d = useDesk();
  const qc = useQueryClient();
  const club = d.club!;
  const scope = d.scope!;
  const tz = club.timezone;
  const params = useLocalSearchParams<{ booking?: string; day?: string }>();
  const [selected, setSelected] = useState<string | null>(params.booking ?? null);
  const today = useToday(tz);   // date rollover: midnight and the return to the foreground (12 Dec)
  const day = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : today;
  const rows = useQuery({ queryKey: deskKey(d, "money", day), queryFn: () => d.source.moneyDay(club.club_id, day), refetchInterval: 30_000 });
  const drawer = useQuery({ queryKey: deskKey(d, "drawer"), queryFn: () => d.source.cashSession(club.club_id) });
  const totals = useQuery({ queryKey: deskKey(d, "period", today, today), enabled: offers(club.rank, "money_totals"), queryFn: () => d.source.period(club.club_id, today, today) });
  const pend = useQuery({ queryKey: deskKey(d, "payments-pending"), queryFn: () => pendingPayments(paymentKV, scope), gcTime: 0, staleTime: 0 });
  const reread = () => { void qc.invalidateQueries({ queryKey: deskKey(d) }); void pend.refetch(); };
  const pull = usePullRefresh(() => [rows.refetch(), drawer.refetch(), totals.refetch(), pend.refetch()]);
  const refusal = [rows.data, drawer.data].find((r) => r?.kind === "error") as { message: string } | undefined;
  useEffect(() => { if (refusal) d.onRefusal(refusal.message); }, [refusal?.message]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!offers(club.rank, "money_record")) return <View style={{ padding: space.lg }}><Text>Not available for your role.</Text></View>;
  const list = rows.data?.kind === "ok" ? rows.data.value : [];
  const state = pend.data;
  const blocked = !state || state.kind === "unreadable";          // not read yet, or not readable: take nothing
  const pending = state?.kind === "ok" ? state.list : [];
  const row = selected ? list.find((r) => r.booking_id === selected) : undefined;
  const t = totals.data?.kind === "ok" ? totals.data.value[0] : undefined;
  const elsewhere = pending.filter((p) => p.booking !== row?.booking_id);   // the open sheet shows its own

  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-money"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      {d.useSample ? <SampleBanner /> : null}

      {state?.kind === "unreadable" ? <Damaged reason={state.reason} scope={scope} canReconcile={offers(club.rank, "money_totals")} onRetry={() => void pend.refetch()} onCleared={reread} /> : null}

      {elsewhere.length > 0 ? (
        <Card style={{ backgroundColor: color.warnSoft, borderColor: color.warnInk }}>
          <Text variant="strong" accessibilityRole="header" style={{ color: color.warnInk }}>Not confirmed ({elsewhere.length})</Text>
          <Text variant="secondary">The answer was lost. Check sends the same payment again; it is recorded at most once.</Text>
          {elsewhere.map((p) => <PendingLine key={p.id} p={p} row={list.find((r) => r.booking_id === p.booking)} tz={tz} scope={scope} onChanged={reread} />)}
        </Card>
      ) : null}

      {row ? <PaySheet key={`${scope}|${row.booking_id}`} row={row} pending={pending.find((p) => p.booking === row.booking_id) ?? null} blocked={blocked} tz={tz} scope={scope} onClose={() => setSelected(null)} onChanged={reread} />
        : selected && rows.data?.kind === "ok" ? <NotYet title="That booking is not on this day's list" body="It may have moved or been cancelled. Open it again from the calendar." /> : null}

      <Drawer state={drawer.data} onChanged={reread} refetch={() => drawer.refetch().then((r) => r.data)} />

      {offers(club.rank, "money_totals") ? (
        <>
          <SectionTitle>{`Today, ${today.slice(8)}/${today.slice(5, 7)}`}</SectionTitle>
          {totals.isLoading ? <Loading /> : totals.data?.kind === "unavailable" ? <NotYet title="Day totals not available on this server" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." /> : t ? (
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
        <NotYet title="Desk money not available on this server" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." />
      ) : rows.data?.kind === "ok" ? (
        list.length === 0 ? <Card><Text variant="secondary">No bookings on this day.</Text></Card> : (
          <Card style={{ padding: 0 }}>
            {list.map((r, i) => <MoneyLine key={r.booking_id} r={r} tz={tz} last={i === list.length - 1} unconfirmed={pending.some((p) => p.booking === r.booking_id)} canTake={!blocked} onPress={() => setSelected(r.booking_id)} />)}
          </Card>
        )
      ) : <NotYet title="Couldn't read today's money" body="Pull down to try again." />}
    </ScrollView>
    </KeyboardAware>
  );
}

/**
 * This phone's payment records could not be read with certainty: nothing can be taken here until resolved.
 * Clearing them is a reconciliation, not a receptionist's own say-so (review 10 Dec): only a manager or owner, on
 * their own account, is offered it, after checking the club's money list; a receptionist is told who to ask. A
 * server-recorded reconciliation (so a manager can release a receptionist's phone remotely) is requested of Main.
 */
function Damaged({ reason, scope, canReconcile, onRetry, onCleared }: { reason: string; scope: string; canReconcile: boolean; onRetry: () => void; onCleared: () => void }) {
  const [step, setStep] = useState<0 | 1>(0);
  const [busy, setBusy] = useState(false);
  return (
    <Card style={{ backgroundColor: color.dangerSoft, borderColor: color.danger }}>
      <Text variant="strong" accessibilityRole="alert" style={{ color: color.danger }}>Payments are paused on this phone</Text>
      <Text variant="secondary">This phone can't read its record of unconfirmed payments ({reason}). Until it can, no payment can be taken here, so an earlier payment can't be recorded twice. Other phones and the website are not affected.</Text>
      <Button variant="secondary" label="Try again" onPress={onRetry} testID="money-storage-retry" />
      {!canReconcile ? (
        <Text variant="body" testID="money-storage-ask">Ask the club's manager or owner to check today's money for any payment you took on this phone. Until this phone's record can be read, take payments on another phone or on the website.</Text>
      ) : step === 0 ? <Button variant="quiet" label="Reconcile and clear this phone's record…" onPress={() => setStep(1)} testID="money-storage-clear" /> : (
        <>
          <Text variant="body">First check today's money list (or the website) for any payment taken on this phone under your account that may be missing or doubled, and correct it. Clearing then removes this phone's record of unconfirmed payments; it can't be undone.</Text>
          <Button variant="dangerSolid" label="I reconciled the money: clear the record" busy={busy} testID="money-storage-clear-confirm"
            onPress={async () => { setBusy(true); try { await clearDamagedRecords(paymentKV, scope); onCleared(); } finally { setBusy(false); setStep(0); } }} />
          <Button variant="quiet" label="Cancel" onPress={() => setStep(0)} />
        </>
      )}
    </Card>
  );
}

function MoneyLine({ r, tz, last, unconfirmed, canTake, onPress }: { r: MoneyRow; tz: string; last: boolean; unconfirmed: boolean; canTake: boolean; onPress: () => void }) {
  const state = r.paid_online ? "Paid online" : unconfirmed ? "Not confirmed" : r.outstanding_cents > 0 ? (r.paid_cents > 0 ? "Part paid" : "Not paid") : r.due_cents > 0 ? "✓ Fully paid" : "Nothing owed";
  const tone = unconfirmed || r.outstanding_cents > 0 ? color.warnInk : color.cedarDeep;
  const can = canTake && !unconfirmed && !r.paid_online && r.outstanding_cents > 0;
  return (
    <View style={{ padding: space.md, gap: 4, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.line }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }} accessible
        accessibilityLabel={`${timeIn(r.start_at, tz)}, ${r.court}, ${r.customer ?? "booking"}: ${state.replace("✓ ", "")}. Total ${usd(r.due_cents)}, paid ${usd(r.paid_cents)}, outstanding ${usd(r.outstanding_cents)}`}>
        <Text variant="strong" numberOfLines={1} style={{ flex: 1 }}>{timeIn(r.start_at, tz)} · {r.court}</Text>
        <Text variant="strong" style={{ color: tone }}>{state}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" }}>
        <Text variant="secondary" numberOfLines={2} style={{ flexShrink: 1 }}>{r.customer ?? "Booking"}</Text>
        {r.status === "cancelled" ? <StatusChip kind="cancelled" /> : r.status === "no_show" ? <StatusChip kind="no_show" /> : null}
      </View>
      <Text variant="caption">Total {usd(r.due_cents)} · Paid {usd(r.paid_cents)} · Outstanding {usd(r.outstanding_cents)}{r.refunded_cents ? ` · refunded ${usd(r.refunded_cents)}` : ""}</Text>
      {can ? <Button variant="secondary" label="Take a payment" onPress={onPress} testID={`pay-${r.booking_id}`} /> : null}
    </View>
  );
}

const outcomeText = (o: PaymentOutcome, c: number, m: Method): Said => {
  switch (o.kind) {
    case "recorded": return { ok: true, text: o.replayed ? `Already recorded the first time: ${usd(c)} ${m}, not twice. Still owed ${usd(o.outstanding_cents)}.` : `Recorded ${usd(c)} ${m}. Still owed ${usd(o.outstanding_cents)}.` };
    case "refused": return { ok: false, text: o.text };
    case "uncertain": return { ok: false, text: o.text };
    case "blocked": return { ok: false, text: `${usd(o.pending.cents)} ${o.pending.method} for this booking is not confirmed yet. Check it first.` };
    case "storage": return { ok: false, text: "Payments are paused on this phone: its record of unconfirmed payments can't be read. Nothing was sent." };
    case "not_sent": return { ok: false, text: o.text };
  }
};

/** An unconfirmed payment of a booking whose sheet is not open: one line, one Check. */
function PendingLine({ p, row, tz, scope, onChanged }: { p: PendingPayment; row?: MoneyRow; tz: string; scope: string; onChanged: () => void }) {
  const d = useDesk();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const inflight = useRef(false);
  const check = async () => {
    if (inflight.current) return;
    inflight.current = true; setBusy(true);
    try { setSaid(outcomeText(await checkPending(paymentKV, scope, p, (b, c, m, id, seen, rev) => d.source.recordPayment(b, c, m, id, seen, rev)), p.cents, p.method)); onChanged(); }
    finally { inflight.current = false; setBusy(false); }
  };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
      <View style={{ flex: 1 }}>
        <Text variant="body">{usd(p.cents)} {p.method} · {row ? `${timeIn(row.start_at, tz)} ${row.court}` : "another day's booking"} · sent {timeIn(new Date(p.at).toISOString(), tz)}</Text>
        {said ? <Text variant="caption" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text> : null}
      </View>
      <Button variant="secondary" label="Check" busy={busy} onPress={() => void check()} testID={`pending-${p.booking}`} />
    </View>
  );
}

/** The payment sheet for one booking. Its request id is made here, once, when the sheet opens. */
function PaySheet({ row, pending, blocked, tz, scope, onClose, onChanged }: { row: MoneyRow; pending: PendingPayment | null; blocked: boolean; tz: string; scope: string; onClose: () => void; onChanged: () => void }) {
  const d = useDesk();
  const [draft, setDraft] = useState(() => Crypto.randomUUID());
  const [method, setMethod] = useState<Method>("cash");
  const [amount, setAmount] = useState(row.outstanding_cents > 0 ? (row.outstanding_cents / 100).toFixed(2) : "");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const [checked, setChecked] = useState(false);      // a Check ran and still could not confirm
  const inflight = useRef(false);
  const cents = parseCents(amount);
  const send = (booking: string, c: number, m: Method, id: string, seen: number, rev: number | null) => d.source.recordPayment(booking, c, m, id, seen, rev);

  const run = async (work: () => Promise<PaymentOutcome>, c: number, m: Method, isCheck = false) => {
    if (inflight.current) return;
    inflight.current = true; setBusy(true); setSaid(null);
    try {
      const o = await work();
      setSaid(outcomeText(o, c, m));
      setChecked(isCheck && o.kind === "uncertain");
      if (o.kind === "recorded" || o.kind === "refused") setDraft(Crypto.randomUUID());   // the next (partial) payment is a new request
      if (o.kind === "recorded") setAmount(o.outstanding_cents > 0 ? (o.outstanding_cents / 100).toFixed(2) : "");
      onChanged();
    } finally { inflight.current = false; setBusy(false); }
  };
  const paid = !row.paid_online && row.due_cents > 0 && row.outstanding_cents === 0;

  return (
    <Card style={{ borderColor: color.cedar }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text variant="strong" accessibilityRole="header" style={{ flex: 1 }}>{timeIn(row.start_at, tz)}–{timeIn(row.end_at, tz)} · {row.court}</Text>
        <Button variant="quiet" label="Close" onPress={onClose} />
      </View>
      <Text variant="secondary">{row.customer ?? "Booking"}</Text>
      <View style={{ flexDirection: "row", gap: space.sm }} accessible accessibilityLabel={`Total ${usd(row.due_cents)}, paid ${usd(row.paid_cents)}, outstanding ${usd(row.outstanding_cents)}`}>
        {([["Total", row.due_cents], ["Paid", row.paid_cents], ["Outstanding", row.outstanding_cents]] as const).map(([l, v]) => (
          <View key={l} style={{ flex: 1, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, padding: space.sm }}>
            <Text variant="caption">{l}</Text>
            <Text variant="strong" style={l === "Outstanding" && v > 0 ? { color: color.warnInk } : undefined}>{usd(v)}</Text>
          </View>
        ))}
      </View>
      {paid && !pending ? <Text variant="strong" style={{ color: color.cedarDeep }}>✓ Fully paid</Text> : null}
      {/* while a payment is unconfirmed, its block below says so once; a failed check adds only "still not confirmed" */}
      {said && !(pending && !said.ok) ? <Text variant="strong" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text> : null}
      {pending ? (
        <>
          <Text variant="strong" accessibilityRole="alert" style={{ color: color.warnInk }}>{checked ? "Still not confirmed" : "Not confirmed"}: {usd(pending.cents)} {pending.method}, sent {timeIn(new Date(pending.at).toISOString(), tz)}</Text>
          <Text variant="caption">Check sends exactly this payment again; it is recorded at most once. Until then this phone takes no other payment for this booking.</Text>
          <Button label="Check" busy={busy} onPress={() => void run(() => checkPending(paymentKV, scope, pending, send), pending.cents, pending.method, true)} testID="money-check" />
        </>
      ) : row.paid_online ? <Text variant="body">Paid online. Nothing is taken at the desk.</Text> : paid ? null : blocked ? (
        <Text variant="body">Payments are paused on this phone (see above).</Text>
      ) : (
        <>
          <View style={{ flexDirection: "row", gap: space.sm }} accessibilityRole="radiogroup">
            <Chip label="Cash" selected={method === "cash"} onPress={() => setMethod("cash")} role="radio" />
            <Chip label="Card" selected={method === "card"} onPress={() => setMethod("card")} role="radio" />
          </View>
          <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel={tr("Amount in US dollars")} placeholder={tr("Amount, e.g. 40.00")} style={input} placeholderTextColor={color.muted} editable={!busy} />
          {amount && cents === null ? <Text variant="caption" style={{ color: color.danger }}>Enter dollars and cents, e.g. 40 or 40.50.</Text> : null}
          <Text variant="caption">{method === "card" ? "Take the card on the club's own machine first. MatchSlot never charges a card." : "Cash goes into your open drawer."}</Text>
          <Button label={cents ? `Record ${usd(cents)} ${method}` : "Record"} disabled={!cents} busy={busy} testID="money-record"
            onPress={() => cents && void run(() => recordPayment(paymentKV, scope, { booking: row.booking_id, cents, method, seen: row.outstanding_cents, rev: row.ledger_rev }, draft, send), cents, method)} />
        </>
      )}
    </Card>
  );
}

/** My cash drawer. Expected cash and the difference are the server's; an unclear answer is checked against it. */
function Drawer({ state, onChanged, refetch }: { state: Read<CashSession | null> | undefined; onChanged: () => void; refetch: () => Promise<Read<CashSession | null> | undefined> }) {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const [float, setFloat] = useState("0");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  if (!state) return <Loading />;
  if (state.kind === "unavailable") return null;
  if (state.kind === "error") return <Text variant="secondary">Couldn't read your cash drawer. Pull to refresh.</Text>;
  const s = state.value;
  const amountOf = (t: string) => (t.trim() === "0" ? 0 : parseCents(t));
  const reconcile = async (what: "open" | "close", sessionId?: string) => {
    const now = await refetch();
    setSaid(drawerAfterUncertain(what, now, sessionId));
    onChanged();
  };
  const open = async () => {
    const c = float.trim() === "" ? 0 : amountOf(float);
    if (c === null) { setSaid({ ok: false, text: "Enter the float in dollars, e.g. 50." }); return; }
    setBusy(true);
    try {
      const r = await d.source.openCash(club.club_id, c);
      if (r.kind === "ok") { setSaid({ ok: true, text: "Drawer open." }); onChanged(); }
      else if (r.kind === "error" && isDecided(r.message)) { setSaid({ ok: false, text: r.message.includes("session_already_open") ? "Your drawer is already open." : "The server refused: enter a float of zero or more." }); onChanged(); }
      else await reconcile("open");
    } finally { setBusy(false); }
  };
  const close = async () => {
    const c = amountOf(counted);
    if (c === null || !s) { setSaid({ ok: false, text: "Enter the cash you counted, e.g. 140.00." }); return; }
    setBusy(true); setConfirmClose(false);
    try {
      const r = await d.source.closeCash(s.session_id, c, note);
      if (r.kind === "ok") { setSaid({ ok: r.value === 0, text: r.value === 0 ? "Drawer closed. The count matches." : `Drawer closed. Difference: ${r.value > 0 ? "+" : "−"}${usd(Math.abs(r.value))} (counted minus expected).` }); onChanged(); }
      else if (r.kind === "error" && isDecided(r.message)) { setSaid({ ok: false, text: r.message.includes("note_required") ? "The count does not match what the server expects. Write a short note explaining the difference." : r.message.includes("session_closed") ? "This drawer was already closed." : "The server refused to close the drawer." }); onChanged(); }
      else await reconcile("close", s.session_id);
    } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text variant="strong" accessibilityRole="header">My cash drawer</Text>
      {s ? (
        <>
          <Text variant="secondary">Open since {timeIn(s.opened_at, club.timezone)} · float {usd(s.float_cents)} · cash recorded into it {usd(s.cash_in_cents)}</Text>
          <Text variant="caption">Count the cash in the drawer and enter it. The server compares your count with what it expects and tells you the difference; the expected figure is shown after closing, in Daily close by staff.</Text>
          <TextInput value={counted} onChangeText={setCounted} keyboardType="decimal-pad" accessibilityLabel={tr("Cash counted in the drawer, in US dollars")} placeholder={tr("Cash counted, e.g. 140.00")} style={input} placeholderTextColor={color.muted} />
          <TextInput value={note} onChangeText={setNote} accessibilityLabel={tr("Note if the count differs")} placeholder={tr("How much and why (needed if the count differs); no customer names")} style={[input, { fontSize: 16 }]} placeholderTextColor={color.muted} />
          <Text variant="caption" testID="drawer-note-privacy">{PERMANENT_TEXT}</Text>
          {confirmClose ? (
            <>
              <Text variant="body">Close with {usd(amountOf(counted) ?? 0)} counted? After closing, no more cash can go into this drawer.</Text>
              <Button label="Yes, close my drawer" busy={busy} onPress={() => void close()} testID="drawer-close-confirm" />
              <Button variant="quiet" label="Cancel" onPress={() => setConfirmClose(false)} />
            </>
          ) : <Button variant="secondary" label="Close my drawer" busy={busy} testID="drawer-close"
            onPress={() => (amountOf(counted) === null ? setSaid({ ok: false, text: "Enter the cash you counted, e.g. 140.00." }) : setConfirmClose(true))} />}
        </>
      ) : (
        <>
          <Text variant="secondary">Closed. Cash payments need your drawer open; card payments don't.</Text>
          <TextInput value={float} onChangeText={setFloat} keyboardType="decimal-pad" accessibilityLabel={tr("Starting float in US dollars")} placeholder={tr("Float, e.g. 50")} style={input} placeholderTextColor={color.muted} />
          <Button variant="secondary" label="Open my drawer" busy={busy} onPress={() => void open()} testID="drawer-open" />
        </>
      )}
      {said ? <Text variant="strong" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text> : null}
      {said && !s ? <Button variant="quiet" label="See today's close (expected, counted, difference)" onPress={() => router.push("/desk/staff-close")} /> : null}
    </Card>
  );
}

export default requireClub(Money);

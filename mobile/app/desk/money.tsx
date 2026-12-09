import { useRef, useState } from "react";
import { requireClub } from "../../components/desk/RequireClub";
import { ScrollView, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, NotYet, SampleBanner, SectionTitle, Stat, usd } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { dayKey, timeIn } from "../../lib/desk/format";
import { friendlyError } from "../../shared/types";
import type { Method } from "../../lib/desk/types";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * PROTOTYPE — money recorded at the desk (cash, card) and the day's totals, against Main's proposed ledger contract
 * (05-LEDGER.md: record_reception_payment with a request id; club_money_day). Neither exists in the database yet, so on
 * a real server this screen says "not available"; the sample club shows the interaction. Every total is the server's.
 * Recording a desk payment never turns on online payments, and nothing here charges anyone.
 */
function Money() {
  const d = useDesk();
  const qc = useQueryClient();
  const club = d.club!;
  const params = useLocalSearchParams<{ booking?: string; cents?: string }>();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = info.data?.kind === "ok" ? info.data.value.club.timezone : "Asia/Beirut";
  const today = dayKey(new Date(), tz);
  const q = useQuery({ queryKey: deskKey(d, "money", today), queryFn: () => d.source.moneyDay(club.club_id, today) });
  const [method, setMethod] = useState<Method>("cash");
  const [amount, setAmount] = useState(params.cents ? (Number(params.cents) / 100).toFixed(2) : "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // one request id per submission: a second tap or a retry records it once (the same rule as walk-ins)
  const req = useRef<{ key: string; id: string } | null>(null);
  if (!offers(club.rank, "money_day")) return <View style={{ padding: space.lg }}><Text>Not available for your role.</Text></View>;
  const cents = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount) * 100) : null;
  const record = async () => {
    if (!params.booking || !cents) return;
    const key = `${params.booking}|${method}|${cents}`;
    if (!req.current || req.current.key !== key) req.current = { key, id: Crypto.randomUUID() };
    setBusy(true);
    const r = await d.source.recordPayment(club.club_id, params.booking, method, cents, req.current.id);
    setBusy(false);
    if (r.kind === "ok") { setMsg({ ok: true, text: r.value.replayed ? `Already recorded: ${usd(cents)} ${method}. Not recorded twice.` : `Recorded ${usd(cents)} ${method}.` }); void qc.invalidateQueries({ queryKey: deskKey(d, "money") }); }
    else if (r.kind === "unavailable") setMsg({ ok: false, text: "Recording money is not available on this server yet (Main's ledger, RM0). Nothing was recorded." });
    else setMsg({ ok: false, text: /network|fetch/i.test(r.message) ? "Couldn't confirm it was recorded. Check today's list before trying again; trying again with the same amount will not record it twice." : friendlyError(r.message) });
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-money">
      {d.useSample ? <SampleBanner /> : null}
      <Card style={{ backgroundColor: color.warnSoft, borderColor: color.warnInk }}>
        <Text variant="label" style={{ color: color.warnInk }}>PROTOTYPE · desk money is not in the database yet (Main's ledger proposal). Recording a desk payment never enables online payment.</Text>
      </Card>
      {params.booking ? (
        <Card>
          <Text variant="strong">Record a payment for this booking</Text>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Chip label="Cash" selected={method === "cash"} onPress={() => setMethod("cash")} role="radio" />
            <Chip label="Card" selected={method === "card"} onPress={() => setMethod("card")} role="radio" />
          </View>
          <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount in US dollars" placeholder="Amount, e.g. 40.00"
            style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 18, color: color.ink }} placeholderTextColor={color.muted} />
          {amount && cents === null ? <Text variant="caption" style={{ color: color.danger }}>Enter dollars and cents, e.g. 40 or 40.50.</Text> : null}
          {msg ? <Text variant="strong" accessibilityRole="alert" style={{ color: msg.ok ? color.cedarDeep : color.danger }}>{msg.text}</Text> : null}
          <Button label={cents ? `Record ${usd(cents)} ${method}` : "Record"} disabled={!cents} busy={busy} onPress={() => void record()} testID="money-record" />
        </Card>
      ) : null}
      <SectionTitle>Today</SectionTitle>
      {q.isLoading ? <Loading /> : q.data?.kind === "unavailable" ? (
        <NotYet title="Today's money not available yet" body="The day's cash and card totals come from the server's ledger (Main, 05-LEDGER, RM0), not deployed. Nothing is added up on the phone." />
      ) : q.data?.kind === "ok" ? (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            <Stat label="Cash at the desk" figure={{ value: q.data.value.cash_cents }} format={usd} />
            <Stat label="Card at the desk" figure={{ value: q.data.value.card_cents }} format={usd} />
            <Stat label="Paid online (MatchSlot)" figure={{ value: q.data.value.online_cents }} format={usd} note="in-app payments are off" />
            <Stat label="Refunds handed back" figure={{ value: q.data.value.refunds_cents }} format={usd} />
          </View>
          <Card style={{ padding: 0 }}>
            {q.data.value.entries.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary">Nothing recorded today.</Text></View> :
              q.data.value.entries.map((e, i, a) => (
                <View key={e.id} style={{ flexDirection: "row", justifyContent: "space-between", padding: space.lg, borderBottomWidth: i < a.length - 1 ? 1 : 0, borderBottomColor: color.line }}
                  accessible accessibilityLabel={`${timeIn(e.at, tz)}, ${e.kind} ${usd(e.amount_cents)} ${e.method}, by ${e.by_name}`}>
                  <View><Text variant="strong">{usd(e.amount_cents)} · {e.method}</Text><Text variant="caption">{timeIn(e.at, tz)} · {e.by_name}</Text></View>
                  <Text variant="label">{e.kind === "payment" ? "Received" : e.kind === "refund" ? "Refund" : "Voided"}</Text>
                </View>
              ))}
          </Card>
        </>
      ) : <NotYet title="Couldn't read today's money" body="Pull back and open this page again." />}
    </ScrollView>
  );
}

export default requireClub(Money);

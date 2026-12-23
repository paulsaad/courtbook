import { tr } from "../../lib/i18n";
import { useRef, useState } from "react";
import { View } from "react-native";
import { TextInput } from "../TextInput";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Text } from "../Text";
import { Button } from "../Button";
import { Card, SectionTitle, usd } from "./ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { dateIn, timeIn } from "../../lib/desk/format";
import { attendanceLine, entryWords, voidErrorText, type VoidState, PERMANENT_TEXT } from "../../lib/desk/history";
import type { LedgerEntry } from "../../lib/desk/source";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * WS5/WS6 (pilot campaign, Main's draft 0152): the booking's money entries and who registered its arrival, newest
 * first, paged by the server. Nothing is hidden or rewritten: a voided payment stays listed with its void under it.
 * Names and reasons are what the server returns for this role (a receptionist sees others' entries as "another staff
 * member"). Voiding is the caller's own payment only (void_reception_payment decides); one request id per payment on
 * this screen; a lost answer is checked by re-reading the ledger, never sent again by itself.
 */
export function BookingHistory({ bookingId, tz }: { bookingId: string; tz: string }) {
  const d = useDesk();
  const qc = useQueryClient();
  const [pages, setPages] = useState(1);
  const led = useQuery({
    queryKey: deskKey(d, "ledger", bookingId, pages),
    queryFn: async () => {
      const out: LedgerEntry[] = []; let total = 0;
      for (let p = 0; p < pages; p++) {
        const r = await d.source.ledger(bookingId, out.length);
        if (r.kind !== "ok") return out.length ? { kind: "ok" as const, rows: out, total } : r;
        if (p === 0) total = r.value.total;
        out.push(...r.value.rows);
        if (!r.value.rows.length) break;
      }
      return { kind: "ok" as const, rows: out, total };
    },
    refetchInterval: 30_000,
  });
  const att = useQuery({ queryKey: deskKey(d, "attendance", bookingId), queryFn: () => d.source.attendance(bookingId), refetchInterval: 60_000 });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: deskKey(d, "ledger", bookingId) }), qc.invalidateQueries({ queryKey: deskKey(d, "money") }),
    qc.invalidateQueries({ queryKey: deskKey(d, "staff-close") })]);
  const v = led.data;
  return (
    <View style={{ gap: space.xs }} testID="desk-booking-history">
      <SectionTitle>Arrival</SectionTitle>
      <Card>
        {att.isLoading ? <Text variant="secondary">Reading…</Text>
          : att.data?.kind === "unavailable" ? <Text variant="secondary">Who registered the arrival isn't available on this server yet.</Text>
          : att.data?.kind !== "ok" ? <Text variant="secondary">Couldn't read the arrival record. Pull down to try again.</Text>
          : att.data.value.length === 0 ? <Text variant="secondary">No arrival or no-show registered.</Text>
          : att.data.value.map((a, i) => <Text key={`${a.kind}-${a.at}-${i}`} variant={a.current ? "body" : "caption"}>{attendanceLine(a, tz)}</Text>)}
      </Card>

      <SectionTitle>Money entries</SectionTitle>
      <Card>
        {led.isLoading ? <Text variant="secondary">Reading the entries…</Text>
          : !v ? null : v.kind === "unavailable" ? <Text variant="secondary">The payment history isn't available on this server yet.</Text>
          : v.kind === "error" ? <Text variant="secondary">{v.message.includes("not_found") ? "You can't see this booking's money." : "Couldn't read the entries. Pull down to try again."}</Text>
          : v.rows.length === 0 ? <Text variant="secondary">No money recorded for this booking.</Text> : (
            <>
              <Text variant="caption">{`${v.rows.length < v.total ? `${v.rows.length} of ${v.total} entries` : `${v.total} ${v.total === 1 ? "entry" : "entries"}`}, newest first. Entries are never deleted: a correction is a new entry.`}</Text>
              {v.rows.map((e) => <Entry key={e.entry_id} e={e} all={v.rows} tz={tz} onChanged={refresh} />)}
              {v.rows.length < v.total ? <Button variant="secondary" label={`Show older entries (${v.total - v.rows.length} more)`} onPress={() => setPages(pages + 1)} /> : null}
            </>
          )}
      </Card>
    </View>
  );
}

function Entry({ e, all, tz, onChanged }: { e: LedgerEntry; all: LedgerEntry[]; tz: string; onChanged: () => Promise<unknown> }) {
  const d = useDesk();
  const req = useRef<string | null>(null);   // one request id for this payment's void on this screen: a retry can't void twice
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [state, setState] = useState<VoidState>({ kind: "idle" });
  const w = entryWords(e, all, tz);
  const send = async () => {
    if (!reason.trim()) { setState({ kind: "refused", text: voidErrorText("reason_required") }); return; }
    req.current ??= Crypto.randomUUID();
    setState({ kind: "sending" });
    const r = await d.source.voidPayment(e.entry_id, reason.trim(), req.current);
    if (r.kind === "ok") { setState({ kind: "done" }); setOpen(false); await onChanged(); return; }
    if (r.kind === "error" && r.networkLost) {
      // uncertain: read the ledger again; the void either shows (reversed_by_entry) or it does not
      setState({ kind: "checking" });
      const again = await d.source.ledger(e.booking_id, 0);
      const landed = again.kind === "ok" && again.value.rows.some((x) => x.entry_id === e.entry_id && x.reversed_by_entry !== null);
      setState(landed ? { kind: "done" } : { kind: "uncertain" });
      if (landed) { setOpen(false); await onChanged(); }
      return;
    }
    setState({ kind: "refused", text: voidErrorText(r.kind === "error" ? r.message : undefined) });
    await onChanged();
  };
  return (
    <View style={{ paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line, gap: 2 }} accessible={!open} accessibilityLabel={`${w.title}. ${w.detail}`} testID={`ledger-${e.entry_id}`}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm, flexWrap: "wrap" }}>
        <Text variant="strong" style={{ flexShrink: 1 }}>{w.title}</Text>
        <Text variant="strong" style={{ color: e.amount_cents < 0 ? color.danger : color.ink }}>{`${e.amount_cents < 0 ? "−" : ""}${usd(Math.abs(e.amount_cents))}`}</Text>
      </View>
      <Text variant="secondary">{`${dateIn(e.recorded_at, tz)} ${timeIn(e.recorded_at, tz)} · ${w.detail}`}</Text>
      {e.reason ? <Text variant="caption">{`Reason: ${e.reason}`}</Text> : null}
      {state.kind === "done" ? <Text variant="strong" accessibilityRole="alert" style={{ color: color.cedarDeep }}>Voided. The booking's balance is the server's again below.</Text> : null}
      {e.can_void && e.reversed_by_entry === null && state.kind !== "done" ? (
        open ? (
          <View style={{ gap: space.sm, marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.ground }}>
            <Text variant="strong">{`Void your ${e.method ?? ""} payment of ${usd(e.amount_cents)} from ${timeIn(e.recorded_at, tz)}?`}</Text>
            <Text variant="caption">The payment stays in the history with a void under it. What the booking owes is recalculated by the server. A cash void comes out of your open drawer.</Text>
            <Text variant="caption" testID="void-reason-privacy">{PERMANENT_TEXT}</Text>
            <TextInput value={reason} onChangeText={setReason} placeholder={tr("Reason (required), e.g. charged twice; no customer names")} accessibilityLabel={tr("Reason for voiding this payment")} maxLength={200}
              style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink }} placeholderTextColor={color.muted} />
            <Button label="Yes, void this payment" busy={state.kind === "sending" || state.kind === "checking"} onPress={() => void send()} testID={`void-confirm-${e.entry_id}`} />
            <Button variant="quiet" label="Keep it" onPress={() => { setOpen(false); setState({ kind: "idle" }); }} />
          </View>
        ) : <Button variant="secondary" label="Void this payment" onPress={() => setOpen(true)} testID={`void-${e.entry_id}`} />
      ) : null}
      {state.kind === "uncertain" ? <Text variant="strong" accessibilityRole="alert" style={{ color: color.warnInk }}>No answer from the server, and the void doesn't show yet. Pull down in a moment; trying again uses the same request, so it can't be voided twice.</Text> : null}
      {state.kind === "refused" ? <Text variant="strong" accessibilityRole="alert" style={{ color: color.danger }}>{state.text}</Text> : null}
    </View>
  );
}

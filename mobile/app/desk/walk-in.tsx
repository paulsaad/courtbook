import { isArabic, tr } from "../../lib/i18n";
/** A10: the hour unit, as lib/courts durationLabel writes it */
const HOUR = isArabic ? "س" : "h";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClubReadFailed } from "../../components/desk/ClubReadFailed";
import { useFollowingDay } from "../../lib/days";
import { requireClub } from "../../components/desk/RequireClub";
import { ScrollView, View, StyleSheet } from "react-native";
import { TextInput } from "../../components/TextInput";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { KeyboardAware } from "../../components/KeyboardAware";
import { Card, SampleBanner, SectionTitle, StatusChip, usd } from "../../components/desk/ui";
import { deskKey, deskKV, useDesk } from "../../lib/desk/context";
import { courtDay, hm } from "../../lib/desk/calendar";
import { addDays, atMinute, dateIn, dayKey, dayLabel, midnightIn, minuteOf, timeIn } from "../../lib/desk/format";
import { beginWalkIn, pendingWalkIns, settleWalkIn, type Outcome, type Pending, type WalkIn } from "../../lib/desk/walkIn";
import { bookingDurations } from "../../shared/durations";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * New booking at the desk (walk-in or phone call), in one screen: court → day → start → length → price (the server's
 * quote) → guest → Book. Opened from a free period of the calendar, it arrives filled in.
 *
 * Duplicates: the request id is recorded on the phone BEFORE sending, and every retry of the same details reuses it
 * (0128). A lost answer is never reported as a failure: the screen says it is not sure, and offers Check (ask the
 * database), Send again (same id: it returns the booking if it landed) or Discard (withdraw, which also returns the
 * booking if it landed meanwhile). Only a refusal from the database says "nothing was booked".
 */
function WalkInScreen() {
  const d = useDesk();
  const router = useRouter();
  const qc = useQueryClient();
  const club = d.club!;
  const params = useLocalSearchParams<{ court?: string; start?: string }>();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const c = info.data?.kind === "ok" ? info.data.value : null;
  const tz = c?.club.timezone ?? "Asia/Beirut";
  const [court, setCourt] = useState<string | null>(params.court ?? null);
  const [day, setDay, today] = useFollowingDay(tz, params.start ? dayKey(new Date(params.start), tz) : null, false);   // date rollover (12 Dec)
  const [startMin, setStartMin] = useState<number | null>(params.start ? minuteOf(params.start, dayKey(new Date(params.start), tz), tz) : null);
  const [mins, setMins] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [current, setCurrent] = useState<Pending | null>(null);
  const sending = useRef(false);

  useEffect(() => { if (!court && c?.courts[0]) setCourt(c.courts[0].id); }, [c, court]);
  const durations = c ? bookingDurations({ slotMinutes: c.club.slot_minutes, minMinutes: c.club.min_booking_minutes, maxMinutes: c.club.max_booking_minutes }) : [];
  useEffect(() => { if (mins === null && durations.length) setMins(durations.includes(60) ? 60 : durations[0]); }, [durations, mins]);

  const from = midnightIn(day, tz).toISOString(), to = midnightIn(addDays(day, 1), tz).toISOString();
  const dayQ = useQuery({ queryKey: deskKey(d, "day", day), enabled: !!c, queryFn: () => d.source.day(club.club_id, from, to) });
  const pend = useQuery({ queryKey: deskKey(d, "pending"), queryFn: () => pendingWalkIns(deskKV, d.scope ?? "none") });
  const guests = useQuery({ queryKey: deskKey(d, "guests", name.trim().slice(0, 3)), enabled: name.trim().length >= 2, queryFn: () => d.source.recentGuests(club.club_id, name.trim()) });

  const nowMin = day === today ? minuteOf(Date.now(), day, tz) : -1;
  const starts = useMemo(() => {
    if (!c || !court || dayQ.data?.kind !== "ok") return [];
    const k = c.courts.find((x) => x.id === court);
    if (!k) return [];
    return courtDay(c.club, k, dayQ.data.value.bookings, dayQ.data.value.blocks, nowMin).filter((x) => x.kind === "free" && !x.past).map((x) => x.start);
  }, [c, court, dayQ.data, nowMin]);
  const startIso = startMin !== null ? atMinute(day, startMin, tz).toISOString() : null;
  const endIso = startMin !== null && mins ? atMinute(day, startMin + mins, tz).toISOString() : null;
  const quote = useQuery({ queryKey: deskKey(d, "quote", court, startIso, endIso), enabled: !!(court && startIso && endIso), queryFn: () => d.source.quote(court!, startIso!, endIso!) });

  if (!c) return info.data && info.data.kind !== "ok"
    ? <ClubReadFailed read={info.data} onRetry={() => info.refetch()} />
    : <Loading label="Opening the desk" />;
  const w: WalkIn | null = court && startIso && endIso ? { club: club.club_id, court, start: startIso, end: endIso, name, phone } : null;
  const ready = !!w && name.trim().length > 0 && quote.data?.kind === "ok";

  const send = async (p: Pending) => {
    if (sending.current) return;          // a second tap while sending does nothing (and would reuse the same id anyway)
    sending.current = true; setBusy(true); setCurrent(p);
    try {
      const o = await d.source.walkIn(p.w, p.id);
      setOutcome(o);
      if (o.kind !== "uncertain") await settleWalkIn(deskKV, d.scope ?? "none", p.id);
      if (o.kind === "refused") d.onRefusal(o.code);
      void qc.invalidateQueries({ queryKey: deskKey(d, "day") });
      void pend.refetch();
    } finally { sending.current = false; setBusy(false); }
  };
  const book = async () => {
    if (!w || !ready) return;
    const p = await beginWalkIn(deskKV, d.scope ?? "none", w, () => Crypto.randomUUID());
    await send(p);
  };
  const check = async (p: Pending) => {
    setBusy(true);
    const r = await d.source.checkRequest(club.club_id, p.id);
    setBusy(false);
    if (r.kind !== "ok") { setOutcome({ kind: "uncertain", text: "Still couldn't reach the server. Nothing has been sent again." }); return; }
    if (r.value === "landed") { await settleWalkIn(deskKV, d.scope ?? "none", p.id); setOutcome({ kind: "booked", booking_id: "", replayed: true }); void pend.refetch(); void qc.invalidateQueries({ queryKey: deskKey(d, "day") }); }
    else setOutcome({ kind: "uncertain", text: "The server never received it. Nothing was booked. You can send it again safely." });
  };
  const discard = async (p: Pending) => {
    setBusy(true);
    const r = await d.source.withdraw(club.club_id, p.id);
    setBusy(false);
    if (r.kind !== "ok") { setOutcome({ kind: "uncertain", text: "Couldn't reach the server to discard it. Try again when online." }); return; }
    await settleWalkIn(deskKV, d.scope ?? "none", p.id);
    setOutcome(r.value === "landed" ? { kind: "booked", booking_id: "", replayed: true } : { kind: "withdrawn" });
    void pend.refetch(); void qc.invalidateQueries({ queryKey: deskKey(d, "day") });
  };

  const courtName = c.courts.find((k) => k.id === (current?.w.court ?? court))?.name ?? "";
  if (outcome && outcome.kind !== "refused") {
    const p = current;
    return (
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.md }} testID="walk-in-outcome">
        {d.useSample ? <SampleBanner /> : null}
        {outcome.kind === "booked" ? (
          <Card>
            <StatusChip kind="confirmed" />
            <Text variant="heading" accessibilityRole="header">{outcome.replayed ? "Already booked" : "Booked"}</Text>
            {p ? <Text variant="body">{courtName} · {dateIn(p.w.start, tz)} · {timeIn(p.w.start, tz)}–{timeIn(p.w.end, tz)}</Text> : null}
            {p ? <Text variant="body">{p.w.name.trim()}{p.w.phone.trim() ? ` · ${p.w.phone.trim()}` : ""}</Text> : null}
            {quote.data?.kind === "ok" ? <Text variant="secondary">{usd(quote.data.value.cents)}, to pay at the club (nothing collected yet)</Text> : null}
            {outcome.replayed ? <Text variant="secondary">It had already been saved; it was not booked twice.</Text> : null}
          </Card>
        ) : outcome.kind === "withdrawn" ? (
          <Card><Text variant="heading">Discarded</Text><Text variant="secondary">Nothing was booked.</Text></Card>
        ) : (
          <Card style={{ borderColor: color.warnInk }}>
            <StatusChip kind="hold" />
            <Text variant="heading" accessibilityRole="alert">Not sure it was saved</Text>
            <Text variant="body">{outcome.text}</Text>
            {p ? <Text variant="secondary">{courtName} · {timeIn(p.w.start, tz)}–{timeIn(p.w.end, tz)} · {p.w.name.trim()}</Text> : null}
            {p ? <>
              <Button label="Check" busy={busy} onPress={() => void check(p)} testID="walk-in-check" />
              <Button variant="secondary" label="Send again (no double booking)" busy={busy} onPress={() => void send(p)} />
              <Button variant="danger" label="Discard" busy={busy} onPress={() => void discard(p)} />
            </> : null}
          </Card>
        )}
        {outcome.kind !== "uncertain" ? <Button label="Done" onPress={() => router.back()} /> : null}
        {outcome.kind === "booked" ? <Button variant="secondary" label="New booking" onPress={() => { setOutcome(null); setCurrent(null); setName(""); setPhone(""); setStartMin(null); }} /> : null}
      </ScrollView>
    );
  }

  const live = pend.data?.live ?? [];
  return (
    <KeyboardAware>
      {d.useSample ? <SampleBanner /> : null}
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: 120 }} testID="walk-in-form">
        {live.length > 0 ? (
          <Card style={{ borderColor: color.warnInk }}>
            <Text variant="strong">{live.length} earlier booking{live.length > 1 ? "s" : ""} not confirmed</Text>
            {live.map((p) => (
              <View key={p.id} style={{ gap: space.xs }}>
                <Text variant="secondary">{c.courts.find((k) => k.id === p.w.court)?.name} · {timeIn(p.w.start, tz)}–{timeIn(p.w.end, tz)} · {p.w.name.trim()}</Text>
                <Button variant="secondary" label="Check this one" onPress={() => { setCurrent(p); void check(p); }} />
              </View>
            ))}
          </Card>
        ) : null}

        <SectionTitle>Court</SectionTitle>
        <View style={st.wrap}>
          {c.courts.map((k) => <Chip key={k.id} label={k.name} selected={court === k.id} onPress={() => { setCourt(k.id); setStartMin(null); }} role="radio" />)}
        </View>
        <SectionTitle>Day</SectionTitle>
        <View style={st.wrap}>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => { const k = addDays(today, i); return <Chip key={k} label={i === 0 ? `Today, ${dayLabel(k).slice(5)}` : i === 1 ? `Tomorrow, ${dayLabel(k).slice(5)}` : dayLabel(k)} selected={day === k} onPress={() => { setDay(k); setStartMin(null); }} role="radio" />; })}
        </View>
        <SectionTitle>Start</SectionTitle>
        {dayQ.isLoading ? <Loading /> : starts.length === 0 ? <Text variant="secondary">No free start on this court that day. Try another court or day.</Text> : (
          <View style={st.wrap}>
            {starts.map((m) => <Chip key={m} label={hm(m)} selected={startMin === m} onPress={() => setStartMin(m)} role="radio" testID={`start-${hm(m)}`} />)}
          </View>
        )}
        {startMin !== null && !starts.includes(startMin) && dayQ.data?.kind === "ok" ? <Text variant="secondary" style={{ color: color.danger }}>{hm(startMin)} is no longer free on this court. Choose another start.</Text> : null}
        <SectionTitle>Length</SectionTitle>
        <View style={st.wrap}>
          {durations.map((m) => <Chip key={m} label={m % 60 ? `${Math.floor(m / 60)} ${HOUR} ${m % 60}` : `${m / 60} ${HOUR}`} selected={mins === m} onPress={() => setMins(m)} role="radio" />)}
        </View>
        <SectionTitle>Guest</SectionTitle>
        <TextInput value={name} onChangeText={setName} placeholder={tr("Name (required)")} accessibilityLabel={tr("Guest name, required")} autoCapitalize="words" style={st.input} placeholderTextColor={color.muted} testID="guest-name" />
        {guests.data?.kind === "ok" && guests.data.value.length > 0 && !guests.data.value.some((g) => g.name === name.trim()) ? (
          <View style={st.wrap}>{guests.data.value.slice(0, 4).map((g) => <Chip key={g.name} label={g.name} onPress={() => { setName(g.name); setPhone(g.phone ?? ""); }} />)}</View>
        ) : null}
        <TextInput value={phone} onChangeText={setPhone} placeholder={tr("Phone (optional)")} accessibilityLabel={tr("Guest phone, optional")} keyboardType="phone-pad" style={st.input} placeholderTextColor={color.muted} />

        <Card style={{ marginTop: space.md }}>
          <Text variant="eyebrow">Summary</Text>
          <Text variant="strong">{court ? c.courts.find((k) => k.id === court)?.name : "Choose a court"}{startMin !== null && mins ? ` · ${hm(startMin)}–${hm(startMin + mins)}` : ""}</Text>
          {quote.data?.kind === "ok" ? <Text variant="body" accessibilityLabel={`Price ${usd(quote.data.value.cents)}, to pay at the club`}><Text variant="score" style={{ fontSize: 22, lineHeight: 26 }}>{usd(quote.data.value.cents)}</Text> · to pay at the club</Text>
            : quote.isFetching ? <Text variant="secondary">Getting the price…</Text>
            : quote.data ? <Text variant="secondary" style={{ color: color.danger }}>The price isn't available, so this can't be booked yet. {quote.data.kind === "unavailable" ? quote.data.reason : ""}</Text>
            : <Text variant="secondary">Choose a start and length to see the price.</Text>}
          {outcome?.kind === "refused" ? <Text variant="body" accessibilityRole="alert" style={{ color: color.danger }}>Not booked: {outcome.text}</Text> : null}
        </Card>
        <Button label={ready ? `Book ${quote.data?.kind === "ok" ? usd(quote.data.value.cents) : ""}` : "Book"} disabled={!ready} busy={busy} onPress={() => void book()} testID="walk-in-book" />
      </ScrollView>
    </KeyboardAware>
  );
}

const st = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  input: { minHeight: TOUCH, borderWidth: 1, borderColor: color.line2, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink },
});

export default requireClub(WalkInScreen);

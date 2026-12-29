import { tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { ClubReadFailed } from "../../components/desk/ClubReadFailed";
import { useFollowingDay } from "../../lib/days";
import { requireClub } from "../../components/desk/RequireClub";
import { ScrollView, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { courtDay, hm } from "../../lib/desk/calendar";
import { addDays, atMinute, dayKey, dayLabel, midnightIn, minuteOf } from "../../lib/desk/format";
import { blockErrorText } from "../../shared/types";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * Close a court for a period (staff_block, 0076). Only free periods can be closed: a booking is never removed by a
 * closure (the database refuses an overlap). Any staff of the club (receptionist and up, as
 * staff_block itself; Paul 14 Dec); the server checks again.
 */
const REASONS = ["Maintenance", "Weather", "Event", "Coaching", "Other"];
function CloseCourt() {
  const d = useDesk();
  const router = useRouter();
  const qc = useQueryClient();
  const club = d.club!;
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const c = info.data?.kind === "ok" ? info.data.value : null;
  const tz = c?.club.timezone ?? "Asia/Beirut";
  const [day, setDay, today] = useFollowingDay(tz, null, false);   // date rollover: follows midnight; no past days (12 Dec)
  const [court, setCourt] = useState<string | null>(null);
  const [start, setStart] = useState<number | null>(null);
  const [end, setEnd] = useState<number | null>(null);
  const [reason, setReason] = useState("Maintenance");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const q = useQuery({ queryKey: deskKey(d, "day", day), enabled: !!c, queryFn: () => d.source.day(club.club_id, midnightIn(day, tz).toISOString(), midnightIn(addDays(day, 1), tz).toISOString()) });
  if (!offers(club.rank, "close_court")) return <View style={{ padding: space.lg }}><Text>Closing a court is for the club's staff.</Text></View>;
  if (!c) return info.data && info.data.kind !== "ok"
    ? <ClubReadFailed read={info.data} onRetry={() => info.refetch()} />
    : <Loading />;
  const k = c.courts.find((x) => x.id === court) ?? null;
  const nowMin = day === today ? minuteOf(Date.now(), day, tz) : -1;
  const cells = k && q.data?.kind === "ok" ? courtDay(c.club, k, q.data.value.bookings, q.data.value.blocks, nowMin) : [];
  const freeStarts = cells.filter((x) => x.kind === "free" && !x.past).map((x) => x.start);
  // ends: consecutive free slots from the start, up to the next booking, hold or closure
  const ends: number[] = [];
  if (start !== null) for (let m = start; freeStarts.includes(m); m += c.club.slot_minutes) ends.push(m + c.club.slot_minutes);
  const submit = async () => {
    if (!k || start === null || end === null) return;
    setBusy(true);
    const r = await d.source.closeCourt(club.club_id, k.id, atMinute(day, start, tz).toISOString(), atMinute(day, end, tz).toISOString(), note.trim() ? `${reason}: ${note.trim()}` : reason);
    setBusy(false);
    if (r.kind === "ok") { setMsg({ ok: true, text: `${k.name} is closed ${hm(start)}–${hm(end)}.` }); void qc.invalidateQueries({ queryKey: deskKey(d, "day") }); }
    else { setMsg({ ok: false, text: r.kind === "unavailable" ? r.reason : blockErrorText(r.message, c.club) }); d.onRefusal(r.kind === "error" ? r.message : ""); }
  };
  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-close">
      {d.useSample ? <SampleBanner /> : null}
      <SectionTitle>Court</SectionTitle>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{c.courts.map((x) => <Chip key={x.id} label={x.name} selected={court === x.id} onPress={() => { setCourt(x.id); setStart(null); setEnd(null); }} role="radio" />)}</View>
      <SectionTitle>Day</SectionTitle>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{[0, 1, 2, 3, 4, 5, 6].map((i) => { const dk = addDays(today, i); return <Chip key={dk} label={i === 0 ? `Today, ${dayLabel(dk).slice(5)}` : dayLabel(dk)} selected={day === dk} onPress={() => { setDay(dk); setStart(null); setEnd(null); }} role="radio" />; })}</View>
      {k ? <>
        <SectionTitle>From</SectionTitle>
        {freeStarts.length === 0 ? <Text variant="secondary">No free time left on this court that day.</Text> :
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{freeStarts.map((m) => <Chip key={m} label={hm(m)} selected={start === m} onPress={() => { setStart(m); setEnd(null); }} role="radio" />)}</View>}
        {start !== null ? <>
          <SectionTitle>Until</SectionTitle>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{ends.map((m) => <Chip key={m} label={hm(m)} selected={end === m} onPress={() => setEnd(m)} role="radio" />)}</View>
          <Text variant="caption">Only free time can be closed. Bookings stay; move or cancel them first if needed.</Text>
        </> : null}
      </> : null}
      <SectionTitle>Reason</SectionTitle>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{REASONS.map((r) => <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} role="radio" />)}</View>
      <TextInput value={note} onChangeText={setNote} placeholder={tr("Note for the team (optional; no customer names)")} accessibilityLabel={tr("Note, optional")} maxLength={120}
        style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink }} placeholderTextColor={color.muted} />
      {msg ? <Card><Text variant="strong" accessibilityRole="alert" style={{ color: msg.ok ? color.cedarDeep : color.danger }}>{msg.text}</Text></Card> : null}
      <Button label={k && start !== null && end !== null ? `Close ${k.name} ${hm(start)}–${hm(end)}` : "Close the court"} disabled={!k || start === null || end === null} busy={busy} onPress={() => void submit()} />
      {msg?.ok ? <Button variant="secondary" label="Done" onPress={() => router.back()} /> : null}
    </ScrollView>
    </KeyboardAware>
  );
}

export default requireClub(CloseCourt, "close_court");

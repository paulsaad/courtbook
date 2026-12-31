import { tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { useToday } from "../../lib/days";
import { ScrollView, StyleSheet, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { requireClub } from "../../components/desk/RequireClub";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, Row, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { addDays, dateIn, dayKey, dayLabel, timeIn } from "../../lib/desk/format";
import {
  WEEKDAYS, datesArg, dateRuleProblem, hhmm, hoursErrorText, seriesArgs, seriesProblem, seriesVerdict, weekFromRows, weekProblem, weeklyArg,
  type DateRule, type Interval, type OutsideRow, type Series, type SeriesRow, type Week,
} from "../../lib/desk/hours";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * Hours & closures on the phone (Paul, 10 Dec): managers and owners set the weekly opening periods, special dates and
 * recurring court closures with the SAME database functions as the website's /staff/[slug]/hours page (club_set_hours,
 * staff_block_series, staff_end_block_series). Every change is checked first (dry run): the bookings it would leave
 * outside the hours are listed and stay booked (never cancelled or moved); saving acknowledges exactly that number, and
 * the server refuses if it changed in between. Receptionists see the hours and the bookings outside them, read-only.
 */
function Hours() {
  const d = useDesk();
  const qc = useQueryClient();
  const club = d.club!;
  const canEdit = offers(club.rank, "settings_edit");
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = info.data?.kind === "ok" ? info.data.value.club.timezone : "Asia/Beirut";
  const today = useToday(tz);   // date rollover: midnight and the return to the foreground (12 Dec)
  const weekQ = useQuery({ queryKey: deskKey(d, "hours-week"), queryFn: () => d.source.hoursWeek(club.club_id) });
  const datesQ = useQuery({ queryKey: deskKey(d, "hours-dates"), queryFn: () => d.source.dateExceptions(club.club_id) });
  const outsideQ = useQuery({ queryKey: deskKey(d, "hours-outside"), queryFn: () => d.source.outsideHours(club.club_id) });
  const seriesQ = useQuery({ queryKey: deskKey(d, "hours-series"), queryFn: () => d.source.seriesList(club.club_id) });

  const [week, setWeek] = useState<Week | null>(null);
  const [rules, setRules] = useState<DateRule[]>([]);
  const [check, setCheck] = useState<{ rows: OutsideRow[]; weekly: ReturnType<typeof weeklyArg> | null; dates: DateRule[] | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (info.isLoading || weekQ.isLoading) return <Loading label="Opening the hours" />;
  if (info.data?.kind !== "ok" || weekQ.data?.kind !== "ok") return <View style={{ padding: space.lg }}><Text>Couldn't read the hours. Pull down or try again.</Text></View>;
  const courts = info.data.value.courts;
  const serverWeek = weekFromRows(weekQ.data.value);
  const shown = week ?? serverWeek;
  const weekChanged = week !== null && JSON.stringify(weeklyArg(week)) !== JSON.stringify(weeklyArg(serverWeek));
  const pending = weekChanged || rules.length > 0;
  const refresh = () => { for (const k of ["hours-week", "hours-dates", "hours-outside", "hours-series", "hours", "day"]) void qc.invalidateQueries({ queryKey: deskKey(d, k) }); };
  const edit = (f: (w: Week) => void) => { const w = JSON.parse(JSON.stringify(shown)) as Week; f(w); setWeek(w); setCheck(null); setMsg(null); };

  const runCheck = async () => {
    const problem = week ? weekProblem(week) : null;
    const rp = rules.map((r) => dateRuleProblem(r, today)).find(Boolean);
    if (problem || rp) { setMsg(problem ?? rp ?? null); return; }
    setBusy(true); setMsg(null);
    const weekly = weekChanged ? weeklyArg(week!) : null, dates = rules.length ? datesArg(rules) : null;
    const r = await d.source.setHours(club.club_id, weekly, dates, true, 0);
    setBusy(false);
    if (r.kind === "ok") setCheck({ rows: r.value, weekly, dates });
    else setMsg(r.kind === "unavailable" ? "Not available on this server yet." : hoursErrorText(r.message));
  };
  const save = async () => {
    if (!check) return;
    setBusy(true);
    const r = await d.source.setHours(club.club_id, check.weekly, check.dates, false, check.rows.length);
    setBusy(false);
    if (r.kind === "ok") { setWeek(null); setRules([]); setCheck(null); setMsg("Saved. The calendar and the app follow the new hours."); refresh(); }
    else { setCheck(null); setMsg(hoursErrorText(r.kind === "error" ? r.message : undefined)); }
  };

  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="desk-hours">
      {d.useSample ? <SampleBanner /> : null}
      {!canEdit ? <Card><Text variant="secondary">Managers and owners change the hours. You can see them here.</Text></Card> : null}

      <SectionTitle>Weekly hours</SectionTitle>
      <Card>
        {WEEKDAYS.map(({ d: wd, name }) => (
          <View key={wd} style={st.day} testID={`week-${wd}`}>
            <Text variant="strong" style={{ width: 96 }}>{name}</Text>
            <View style={{ flex: 1, gap: space.xs }}>
              {shown[wd].length === 0 ? <Text variant="secondary">Closed</Text> : shown[wd].map((iv, i) => (
                <View key={i} style={st.periodRow}>
                  {canEdit ? (
                    <>
                      <TimeField value={iv.open} label={`${name} period ${i + 1} opens`} onChange={(v) => edit((w) => { w[wd][i].open = v; })} />
                      <Text>–</Text>
                      <TimeField value={iv.close} label={`${name} period ${i + 1} closes`} onChange={(v) => edit((w) => { w[wd][i].close = v; })} />
                      <Chip label="Remove" onPress={() => edit((w) => { w[wd].splice(i, 1); })} />
                    </>
                  ) : <Text>{iv.open}–{iv.close}</Text>}
                </View>
              ))}
              {canEdit ? (
                <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
                  <Chip label="Add period" onPress={() => edit((w) => { const last = w[wd][w[wd].length - 1]; w[wd].push(last ? { open: last.close < "23:00" ? last.close : "22:00", close: "24:00" } : { open: "08:00", close: "23:00" }); })} />
                  {shown[wd].length ? <Chip label="Closed this day" onPress={() => edit((w) => { w[wd] = []; })} /> : null}
                </View>
              ) : null}
            </View>
          </View>
        ))}
      </Card>

      <SectionTitle>Special days and holidays</SectionTitle>
      <Card style={{ padding: 0 }}>
        {datesQ.data?.kind === "ok" && datesQ.data.value.length ? groupDates(datesQ.data.value).map((g, i, all) => (
          <Row key={g.date} label={dayLabel(g.date)} detail={(g.closed ? "Closed" : g.periods.join(", ")) + (g.note ? ` · ${g.note}` : "")} last={i === all.length - 1}
            onPress={canEdit ? () => { setRules((r) => [...r.filter((x) => x.date !== g.date), { date: g.date, clear: true }]); setCheck(null); } : undefined} />
        )) : <View style={{ padding: space.lg }}><Text variant="secondary">No special days set.</Text></View>}
      </Card>
      {canEdit ? <DateRuleForm today={today} onAdd={(r) => { setRules((x) => [...x.filter((y) => y.date !== r.date), r]); setCheck(null); setMsg(null); }} /> : null}
      {rules.length ? (
        <Card>
          <Text variant="strong">Not saved yet</Text>
          {rules.map((r) => <Text key={r.date} variant="body">{dayLabel(r.date)}: {"clear" in r ? "back to the weekly hours" : "closed" in r ? "closed" : r.intervals.map((i) => `${i.open}–${i.close}`).join(", ")}{"note" in r && r.note ? ` · ${r.note}` : ""}</Text>)}
          <Chip label="Discard these" onPress={() => { setRules([]); setCheck(null); }} />
        </Card>
      ) : null}

      {canEdit && pending ? (
        <Card>
          {!check ? <Button label="Check the change" busy={busy} onPress={() => void runCheck()} testID="hours-check" /> : (
            <>
              <Text variant="strong">{check.rows.length === 0 ? "No booking is affected." : `${check.rows.length} booking${check.rows.length > 1 ? "s" : ""} would be outside the new hours. They stay booked: call the guests if needed.`}</Text>
              {check.rows.slice(0, 20).map((b) => <Text key={b.booking_id} variant="secondary">{dateIn(b.start_at, tz)} · {timeIn(b.start_at, tz)}–{timeIn(b.end_at, tz)} · {b.court_name}{b.name ? ` · ${b.name}` : ""}</Text>)}
              {check.rows.length > 20 ? <Text variant="secondary">…and {check.rows.length - 20} more.</Text> : null}
              <Button label={check.rows.length ? `Save, keeping ${check.rows.length} booking${check.rows.length > 1 ? "s" : ""}` : "Save the hours"} busy={busy} onPress={() => void save()} testID="hours-save" />
              <Button variant="secondary" label="Change something first" onPress={() => setCheck(null)} />
            </>
          )}
        </Card>
      ) : null}
      {msg ? <Card><Text variant="strong" accessibilityRole="alert">{msg}</Text></Card> : null}

      <SectionTitle>Recurring closures</SectionTitle>
      <Card style={{ padding: 0 }}>
        {seriesQ.data?.kind === "ok" && seriesQ.data.value.length ? seriesQ.data.value.map((x, i, all) => (
          <Row key={x.id} label={`${WEEKDAYS[x.isodow - 1].name}s ${hhmm(x.start_min)}–${hhmm(x.end_min)} · ${x.reason}`}
            detail={`${x.court_ids.map((c) => courts.find((k) => k.id === c)?.name ?? "court").join(", ")} · ${dayLabel(x.from_date)} to ${dayLabel(x.until_date)}${x.ended_from ? ` · ended from ${dayLabel(x.ended_from)}` : ""}`}
            last={i === all.length - 1} />
        )) : <View style={{ padding: space.lg }}><Text variant="secondary">No recurring closures.</Text></View>}
      </Card>
      {canEdit && seriesQ.data?.kind === "ok" ? <EndSeries list={seriesQ.data.value.filter((x) => !x.ended_from && x.until_date >= today)} today={today} onDone={refresh} /> : null}
      {canEdit ? <SeriesForm clubId={club.club_id} courts={courts} today={today} tz={tz} onDone={refresh} /> : null}

      <SectionTitle>Bookings outside the hours</SectionTitle>
      <Card style={{ padding: 0 }}>
        {outsideQ.data?.kind === "ok" && outsideQ.data.value.length ? outsideQ.data.value.map((b, i, all) => (
          <Row key={b.booking_id} label={`${dateIn(b.start_at, tz)} · ${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)}`} detail={`${b.court_name}${b.name ? ` · ${b.name}` : ""} · still booked`} last={i === all.length - 1} />
        )) : <View style={{ padding: space.lg }}><Text variant="secondary">None. Every future booking is inside the hours.</Text></View>}
      </Card>
    </ScrollView>
    </KeyboardAware>
  );
}

function groupDates(rows: { on_date: string; open_min: number | null; close_min: number | null; note: string | null }[]) {
  const m = new Map<string, { date: string; closed: boolean; periods: string[]; note: string | null }>();
  for (const r of rows) {
    const g = m.get(r.on_date) ?? { date: r.on_date, closed: false, periods: [], note: r.note };
    if (r.open_min === null || r.close_min === null) g.closed = true; else g.periods.push(`${hhmm(r.open_min)}–${hhmm(r.close_min)}`);
    m.set(r.on_date, g);
  }
  return [...m.values()];
}

function TimeField({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  return <TextInput value={value} onChangeText={(t) => onChange(t.replace(/[^\d:]/g, "").slice(0, 5))} placeholder={tr("HH:MM")} accessibilityLabel={label} keyboardType="numbers-and-punctuation" style={st.time} placeholderTextColor={color.muted} maxLength={5} />;
}

function DateRuleForm({ today, onAdd }: { today: string; onAdd: (r: DateRule) => void }) {
  const [date, setDate] = useState(today);
  const [closed, setClosed] = useState(true);
  const [iv, setIv] = useState<Interval>({ open: "10:00", close: "18:00" });
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const next = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const add = () => {
    const r: DateRule = closed ? { date, closed: true, note } : { date, intervals: [iv], note };
    const p = dateRuleProblem(r, today);
    if (p) { setErr(p); return; }
    setErr(null); onAdd(r); setNote("");
  };
  return (
    <Card>
      <Text variant="strong">Set a special day</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{next.map((k, i) => <Chip key={k} label={i === 0 ? `Today, ${dayLabel(k).slice(5)}` : dayLabel(k)} selected={date === k} onPress={() => setDate(k)} role="radio" />)}</View>
      <TextInput value={date} onChangeText={setDate} placeholder={tr("YYYY-MM-DD (any date up to 400 days ahead)")} accessibilityLabel={tr("Date, year-month-day")} style={st.input} placeholderTextColor={color.muted} maxLength={10} />
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Chip label="Closed all day" selected={closed} onPress={() => setClosed(true)} role="radio" />
        <Chip label="Different hours" selected={!closed} onPress={() => setClosed(false)} role="radio" />
      </View>
      {!closed ? <View style={st.periodRow}><TimeField value={iv.open} label="Opens" onChange={(v) => setIv({ ...iv, open: v })} /><Text>–</Text><TimeField value={iv.close} label="Closes" onChange={(v) => setIv({ ...iv, close: v })} /></View> : null}
      <TextInput value={note} onChangeText={setNote} placeholder={tr("Note players see (optional), e.g. Christmas (no customer names)")} accessibilityLabel={tr("Note, optional")} style={st.input} placeholderTextColor={color.muted} maxLength={80} />
      {err ? <Text variant="strong" accessibilityRole="alert">{err}</Text> : null}
      <Button variant="secondary" label="Add to the change" onPress={add} />
    </Card>
  );
}

function SeriesForm({ clubId, courts, today, tz, onDone }: { clubId: string; courts: { id: string; name: string }[]; today: string; tz: string; onDone: () => void }) {
  const d = useDesk();
  const [s, setS] = useState<Series>({ courts: [], isodow: 1, start: "07:00", end: "09:00", from: today, until: addDays(today, 7 * 8), reason: "" });
  const [rows, setRows] = useState<SeriesRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (p: Partial<Series>) => { setS({ ...s, ...p }); setRows(null); setMsg(null); };
  const dry = async () => {
    const p = seriesProblem(s, today);
    if (p) { setMsg(p); return; }
    setBusy(true);
    const r = await d.source.blockSeries(seriesArgs(clubId, s, true));
    setBusy(false);
    if (r.kind === "ok") setRows(r.value); else setMsg(r.kind === "unavailable" ? "Not available on this server yet." : hoursErrorText(r.message));
  };
  const create = async () => {
    setBusy(true);
    const r = await d.source.blockSeries(seriesArgs(clubId, s, false));
    setBusy(false);
    setRows(null);
    if (r.kind === "ok") { setMsg(`Created: ${seriesVerdict(r.value).create} closures.`); set({ reason: "" }); onDone(); }
    else setMsg(r.kind === "unavailable" ? "Not available on this server yet." : hoursErrorText(r.message));
  };
  const v = rows ? seriesVerdict(rows) : null;
  return (
    <Card>
      <Text variant="strong">Close courts every week</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{courts.map((k) => <Chip key={k.id} label={k.name} selected={s.courts.includes(k.id)} onPress={() => set({ courts: s.courts.includes(k.id) ? s.courts.filter((x) => x !== k.id) : [...s.courts, k.id] })} />)}</View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{WEEKDAYS.map((w) => <Chip key={w.d} label={w.name.slice(0, 3)} selected={s.isodow === w.d} onPress={() => set({ isodow: w.d })} role="radio" />)}</View>
      <View style={st.periodRow}><TimeField value={s.start} label="Closure starts" onChange={(x) => set({ start: x })} /><Text>–</Text><TimeField value={s.end} label="Closure ends" onChange={(x) => set({ end: x })} /></View>
      <View style={st.periodRow}>
        <TextInput value={s.from} onChangeText={(x) => set({ from: x })} placeholder={tr("From YYYY-MM-DD")} accessibilityLabel={tr("First date")} style={[st.input, { flex: 1 }]} maxLength={10} placeholderTextColor={color.muted} />
        <TextInput value={s.until} onChangeText={(x) => set({ until: x })} placeholder={tr("Until YYYY-MM-DD")} accessibilityLabel={tr("Last date")} style={[st.input, { flex: 1 }]} maxLength={10} placeholderTextColor={color.muted} />
      </View>
      <TextInput value={s.reason} onChangeText={(x) => set({ reason: x })} placeholder={tr("Reason (required), e.g. Academy training (no customer names)")} accessibilityLabel={tr("Reason, required")} style={st.input} maxLength={80} placeholderTextColor={color.muted} />
      {!rows ? <Button variant="secondary" label="Check the dates" busy={busy} onPress={() => void dry()} /> : (
        <>
          <Text variant="strong">{v!.create} closure{v!.create === 1 ? "" : "s"} to create{v!.past ? `, ${v!.past} already passed` : ""}.</Text>
          {v!.blocked.length ? (
            <>
              <Text variant="body">In the way on {v!.blocked.length} date{v!.blocked.length > 1 ? "s" : ""}, so nothing can be created:</Text>
              {v!.blocked.slice(0, 12).map((r) => <Text key={`${r.on_date}-${r.court_id}`} variant="secondary">{dayLabel(r.on_date)} · {courts.find((k) => k.id === r.court_id)?.name} · {r.outcome === "booking" ? "a booking" : r.outcome === "block" ? "another closure" : hoursErrorText(r.outcome)}</Text>)}
            </>
          ) : <Button label={`Create ${v!.create} closures`} busy={busy} onPress={() => void create()} />}
        </>
      )}
      {msg ? <Text variant="strong" accessibilityRole="alert">{msg}</Text> : null}
      <Text variant="caption">Times are the club's ({tz}).</Text>
    </Card>
  );
}

function EndSeries({ list, today, onDone }: { list: { id: string; isodow: number; start_min: number; end_min: number; reason: string }[]; today: string; onDone: () => void }) {
  const d = useDesk();
  const [msg, setMsg] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <Card>
      <Text variant="strong">End a recurring closure</Text>
      <Text variant="caption">Removes its closures from today on; the ones already over stay on record.</Text>
      {list.map((x) => (
        <Chip key={x.id} label={`End ${WEEKDAYS[x.isodow - 1].name}s ${hhmm(x.start_min)}–${hhmm(x.end_min)} · ${x.reason}`} onPress={async () => {
          const r = await d.source.endBlockSeries(x.id, today);
          setMsg(r.kind === "ok" ? `Removed ${r.value} closure${r.value === 1 ? "" : "s"}.` : hoursErrorText(r.kind === "error" ? r.message : undefined));
          onDone();
        }} />
      ))}
      {msg ? <Text variant="strong" accessibilityRole="alert">{msg}</Text> : null}
    </Card>
  );
}

const st = StyleSheet.create({
  day: { flexDirection: "row", gap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.line },
  periodRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  time: { minHeight: TOUCH, width: 76, borderWidth: 1, borderColor: color.line2, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.sm, fontFamily: font.regular, fontSize: 16, color: color.ink, textAlign: "center" },
  input: { minHeight: TOUCH, borderWidth: 1, borderColor: color.line2, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink },
});

export default requireClub(Hours);

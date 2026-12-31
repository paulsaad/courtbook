import { ltr, tr, trParts } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { useToday } from "../../lib/days";
import { RefreshControl, ScrollView, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { requireClub } from "../../components/desk/RequireClub";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, NotYet, SampleBanner, SectionTitle, Stat, usd } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { addDays, dayKey, dayLabel } from "../../lib/desk/format";
import { moneyWindow } from "../../lib/desk/moneyWindow";
import { usePullRefresh } from "../../lib/pullRefresh";
import type { PeriodRow, UsageLine } from "../../lib/desk/types";
import { color, font, radius, space, TOUCH } from "../../lib/theme";
import { checkRange, presetRange, PRESET_LABEL, type Preset } from "../../lib/desk/reportRange";
import { useSportName } from "../../lib/sportNames";

/**
 * Reports (manager and up), the website's /staff/<slug>/reports on a phone, from Main's two report functions:
 *  - court use: club_usage_report — totals, by day, court, sport and hour, every minute and ratio the server's;
 *  - money by club day: club_period_report — one row per day, each column with ONE definition (R3: earned is not
 *    received, reserved for later is neither). The app never adds the rows together: a period total of money is the
 *    server's to give (requested from Main), so this screen shows each day's row as it came.
 * A manager's money window is the last 93 club days (D-M1, Paul 11 Dec; lib/desk/moneyWindow.ts); a refusal there says so.
 */
type Range = Preset | "custom";
const pct = (r: number | null) => (r === null ? "n/a" : `${Math.round(r * 1000) / 10}%`);
const hours = (m: number) => `${Math.round(m / 6) / 10} h`;

function Bar({ label, line, a11y }: { label: string; line: UsageLine; a11y: string }) {
  const w = line.occupancy === null ? 0 : Math.min(100, line.occupancy * 100);
  return (
    <View style={{ gap: 4, paddingVertical: space.xs }} accessible accessibilityLabel={a11y}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
        <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>{label}</Text>
        <Text variant="strong">{pct(line.occupancy)}</Text>
      </View>
      <View style={{ height: 10, backgroundColor: color.ground, borderRadius: radius.pill, overflow: "hidden" }}>
        <View style={{ width: `${w}%`, height: 10, backgroundColor: w >= 80 ? color.night : color.cedar }} />
      </View>
    </View>
  );
}

function DayMoney({ r }: { r: PeriodRow }) {
  const cell = (label: string, cents: number) => (
    <View style={{ minWidth: 120, flex: 1 }}><Text variant="caption">{label}</Text><Text variant="strong">{usd(cents)}</Text></View>
  );
  return (
    <View style={{ padding: space.md, gap: space.xs, borderBottomWidth: 1, borderBottomColor: color.line }} accessible
      accessibilityLabel={`${r.day}: earned ${usd(r.earned_cents)}, cash received ${usd(r.cash_received_cents)}, card received ${usd(r.card_received_cents)}, online ${usd(r.online_received_cents)}, still owed ${usd(r.outstanding_cents)}, reserved for later ${usd(r.reserved_future_cents)}${r.waived_cents ? `, waived ${usd(r.waived_cents)}` : ""}, ${r.bookings_played} played`}>
      <Text variant="strong">{trParts([ltr(r.day), `${r.bookings_played} played`, r.no_shows ? `${r.no_shows} no-show${r.no_shows > 1 ? "s" : ""}` : null, r.cancelled ? `${r.cancelled} cancelled` : null])}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {cell("Earned", r.earned_cents)}
        {cell("Cash received", r.cash_received_cents)}
        {cell("Card received", r.card_received_cents)}
        {cell("Still owed", r.outstanding_cents)}
        {r.online_received_cents ? cell("Paid online", r.online_received_cents) : null}
        {r.reserved_future_cents ? cell("Reserved, not played", r.reserved_future_cents) : null}
        {r.waived_cents ? cell("Waived", r.waived_cents) : null}
        {r.refunds_at_club_cents ? cell("Refunded at the club", r.refunds_at_club_cents) : null}
        {r.adjustments_cents ? cell("Adjustments", r.adjustments_cents) : null}
      </View>
    </View>
  );
}

function Reports() {
  const d = useDesk();
  const club = d.club!;
  const tz = club.timezone;
  const sportName = useSportName();
  const today = useToday(tz);   // date rollover: midnight and the return to the foreground (12 Dec)
  const [range, setRange] = useState<Range>("this_week");
  const [custom, setCustom] = useState({ from: addDays(today, -13), to: today });
  const [draft, setDraft] = useState(custom);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [court, setCourt] = useState<string | null>(null);
  const [sport, setSport] = useState<string | null>(null);
  const { from, to } = range === "custom" ? custom : presetRange(range, today);
  const allowed = offers(club.rank, "reports");
  const info = useQuery({ queryKey: deskKey(d, "info"), enabled: allowed, queryFn: () => d.source.club(club.club_id) });
  const courts = info.data?.kind === "ok" ? info.data.value.courts : [];
  // a sport is a filter of its own only when it has more than one court (else it is the same as that court)
  const sports = [...new Set(courts.map((c) => c.sport))].filter((x) => courts.filter((c) => c.sport === x).length > 1);
  const usage = useQuery({ queryKey: deskKey(d, "usage", from, to, court, sport), enabled: allowed, queryFn: () => d.source.usage(club.club_id, from, to, court, sport) });
  // money by day is the whole club (club_period_report has no court or sport filter). Managers: the server allows only
  // its recent club days, so the app asks for what it allows.
  // WS8: the chosen days INTERSECTED with a manager's window (never other days under the chosen label); an empty
  // intersection asks nothing. The server still decides (D-M1) and its refusal is shown as such.
  const { from: moneyFrom, to: moneyTo, any: moneyDays } = moneyWindow(club.rank, from, to, today);   // D-M1: 93 club days
  const money = useQuery({ queryKey: deskKey(d, "period", moneyFrom, moneyTo), enabled: allowed && moneyDays && offers(club.rank, "money_reports"), queryFn: () => d.source.period(club.club_id, moneyFrom, moneyTo) });
  // the period's totals are the server's (club_period_totals): the phone never adds the days up
  const totals = useQuery({ queryKey: deskKey(d, "period-totals", moneyFrom, moneyTo), enabled: allowed && moneyDays && offers(club.rank, "money_reports"), queryFn: () => d.source.periodTotals(club.club_id, moneyFrom, moneyTo) });
  const applyCustom = () => {
    const e = checkRange(draft.from, draft.to, today);
    setRangeError(e);
    if (!e) { setCustom(draft); setRange("custom"); }
  };
  const pull = usePullRefresh(() => [usage.refetch(), money.refetch(), totals.refetch()]);
  if (!allowed) return <View style={{ padding: space.lg }}><Text>Reports are for the club's managers and owner.</Text></View>;
  const u = usage.data?.kind === "ok" ? usage.data.value : null;
  return (
    <KeyboardAware>
    <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-reports" refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      {d.useSample ? <SampleBanner /> : null}
      <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }} accessibilityRole="radiogroup" accessibilityLabel={tr("Period")}>
        {(Object.keys(PRESET_LABEL) as Preset[]).map((k) => <Chip key={k} label={PRESET_LABEL[k]} selected={range === k} onPress={() => setRange(k)} role="radio" />)}
        <Chip label="Dates…" selected={range === "custom"} onPress={() => { setDraft(custom); setRange("custom"); }} role="radio" />
      </View>
      <Text variant="caption" testID="report-basis">{/* WS7: translated in parts; the two-gap sentence "{0}{1} · …" did not match in Arabic */}
        {`${tr(dayLabel(from))}${from === to ? "" : ` – ${tr(dayLabel(to))}`} · ${tr(`club days in ${tz}, both ends included · a week is Monday–Sunday`)}`}</Text>
      {range === "custom" ? (
        <Card>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            {(["from", "to"] as const).map((k) => (
              <View key={k} style={{ flex: 1, gap: 2 }}>
                <Text variant="caption">{k === "from" ? "From (club day)" : "To (club day)"}</Text>
                <TextInput value={draft[k]} onChangeText={(v) => setDraft({ ...draft, [k]: v.trim() })} placeholder={tr("YYYY-MM-DD")} accessibilityLabel={k === "from" ? "First club day, year-month-day" : "Last club day, year-month-day"}
                  autoCapitalize="none" autoCorrect={false} maxLength={10} placeholderTextColor={color.muted}
                  style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink }} />
              </View>
            ))}
          </View>
          {rangeError ? <Text variant="caption" accessibilityRole="alert" style={{ color: color.danger }}>{rangeError}</Text> : null}
          <Button variant="secondary" label="Show these days" onPress={applyCustom} testID="reports-apply-range" />
        </Card>
      ) : null}
      {courts.length > 1 ? (
        <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }} accessibilityRole="radiogroup" accessibilityLabel={tr("Courts in the court-use report")}>
          <Chip label="All courts" selected={!court && !sport} onPress={() => { setCourt(null); setSport(null); }} role="radio" />
          {sports.map((x) => <Chip key={x} label={sportName(x)} selected={sport === x && !court} onPress={() => { setSport(x); setCourt(null); }} role="radio" />)}
          {courts.map((c) => <Chip key={c.id} label={c.name} selected={court === c.id} onPress={() => { setCourt(c.id); setSport(null); }} role="radio" />)}
        </View>
      ) : null}
      <Text variant="caption">Club days {ltr(from)} to {ltr(to)} ({ltr(tz)}). Every figure is the server's.</Text>

      <SectionTitle>Court use</SectionTitle>
      {usage.isLoading ? <Loading label="Reading the report" /> : usage.data?.kind === "unavailable" ? (
        <NotYet title="Court use not available on this server" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." />
      ) : !u ? <NotYet title="Couldn't read court use" body="Pull down to try again." /> : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            <Stat label="Court time booked" figure={u.totals.occupancy === null ? { value: null, reason: "no court was open" } : { value: u.totals.occupancy }} format={(r) => pct(r)}
              note={`${hours(u.totals.booked_min)} of ${hours(u.totals.available_min)} open`} />
            <Stat label="Bookings" figure={{ value: u.totals.bookings }} note={`${u.totals.walk_ins} walk-in · ${u.totals.app} app`} />
            <Stat label="Cancelled" figure={{ value: u.totals.cancelled }} />
            <Stat label="No-shows" figure={{ value: u.totals.no_shows }} note="bookings not played" />
            <Stat label="Court closures" figure={{ value: u.totals.closed_min }} format={hours} note="court time closed (maintenance, events)" />
          </View>
          {u.courts.length ? <><SectionTitle>By court</SectionTitle><Card>
            {u.courts.map((c) => <Bar key={c.court_id} label={`${c.name} · ${c.bookings} bookings`} line={c} a11y={`${c.name}: ${pct(c.occupancy)} booked, ${hours(c.booked_min)} of ${hours(c.available_min)}, ${c.bookings} bookings`} />)}
          </Card></> : null}
          {u.sports.length > 1 ? <><SectionTitle>By sport</SectionTitle><Card>
            {u.sports.map((s) => <Bar key={s.sport} label={`${s.sport} · ${s.bookings} bookings`} line={s} a11y={`${s.sport}: ${pct(s.occupancy)} booked, ${s.bookings} bookings`} />)}
          </Card></> : null}
          {u.hours.length ? <><SectionTitle>Busiest hours</SectionTitle><Card>
            {u.hours.map((h) => <Bar key={h.hour} label={`${String(h.hour).padStart(2, "0")}:00`} line={h} a11y={`${h.hour}:00, ${pct(h.occupancy)} booked`} />)}
          </Card></> : null}
        </>
      )}

      {offers(club.rank, "money_reports") ? (
        <>
          <SectionTitle>Money by day</SectionTitle>
          <Text variant="caption">Earned is the court price of what was played (or owed by a no-show or late cancellation). Received is what the desk recorded, or paid online. They are different things and are never merged. The period totals are the server's own.</Text>
          {totals.data?.kind === "ok" && totals.data.value ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} testID="reports-period-totals">
              <Stat label={`Earned, ${totals.data.value.days} day${totals.data.value.days === 1 ? "" : "s"}`} figure={{ value: totals.data.value.earned_cents }} format={usd} />
              <Stat label="Cash received" figure={{ value: totals.data.value.cash_received_cents }} format={usd} />
              <Stat label="Card received" figure={{ value: totals.data.value.card_received_cents }} format={usd} />
              <Stat label="Still owed" figure={{ value: totals.data.value.outstanding_cents }} format={usd} />
              {totals.data.value.online_received_cents ? <Stat label="Paid online" figure={{ value: totals.data.value.online_received_cents }} format={usd} /> : null}
              <Stat label="Refunds at the club" figure={{ value: totals.data.value.refunds_at_club_cents }} format={usd} />
              <Stat label="Waived" figure={{ value: totals.data.value.waived_cents }} format={usd} />
              {totals.data.value.reserved_future_cents ? <Stat label="Booked for later" figure={{ value: totals.data.value.reserved_future_cents }} format={usd} note="not earned yet" /> : null}
            </View>
          ) : totals.data?.kind === "unavailable" ? <Text variant="caption">Period totals are not available on this server; each day below stands alone.</Text> : null}
          {moneyDays ? <Text variant="caption" testID="money-basis">{`Money for ${dayLabel(moneyFrom)}${moneyFrom === moneyTo ? "" : ` – ${dayLabel(moneyTo)}`} (club days), the whole club (no court or sport filter)${club.rank !== "owner" && (moneyFrom !== from || moneyTo !== to) ? ". Managers see only the club's most recent days; the owner sees any range" : ""}.`}</Text>
            : <NotYet title="No money for these days at your responsibility" body="Managers see money for the club's last 93 days, today included. Choose days in that period. Contact the club's owner for older money; the owner sees any range." />}
          {!moneyDays ? null : money.isLoading ? <Loading /> : money.data?.kind === "unavailable" ? (
            <NotYet title="Money report not available on this server" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." />
          ) : money.data?.kind === "error" ? (
            <NotYet title={money.data.message.includes("forbidden") ? "Not available for your responsibility" : "Couldn't read the money report"} body={money.data.message.includes("forbidden") ? "This range of money is for the club's owner." : "Pull down to try again."} />
          ) : money.data?.kind === "ok" ? (
            <Card style={{ padding: 0 }}>{[...money.data.value].reverse().map((r) => <DayMoney key={r.day} r={r} />)}</Card>
          ) : null}
        </>
      ) : null}
    </ScrollView>
    </KeyboardAware>
  );
}

export default requireClub(Reports, "reports");

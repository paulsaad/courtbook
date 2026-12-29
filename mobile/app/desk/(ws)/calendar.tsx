import { tr } from "../../../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClubReadFailed } from "../../../components/desk/ClubReadFailed";
import { useFollowingDay, useMinuteTick } from "../../../lib/days";
import { usePullRefresh } from "../../../lib/pullRefresh";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../../../components/Text";
import { Chip } from "../../../components/Chip";
import { Segmented } from "../../../components/Segmented";
import { DateStrip, type Day } from "../../../components/DateStrip";
import { Loading } from "../../../components/StateView";
import { Icon } from "../../../components/Icon";
import { SampleBanner } from "../../../components/desk/ui";
import { DayList } from "../../../components/desk/DayList";
import { deskKey, useDesk } from "../../../lib/desk/context";
import { offers } from "../../../lib/desk/access";
import { cellLabel, courtDay, dayEnvelope, filterCourts, hm, hoursFor, summarise, type Cell } from "../../../lib/desk/calendar";
import { useLiveDay } from "../../../lib/desk/live";
import { bookingState, stateText, type BookingStateKey } from "../../../lib/desk/states";
import type { DeskMark } from "../../../lib/desk/types";
import { mergeCancelled } from "../../../lib/desk/dayList";
import { addDays, atMinute, dayKey, dayLabel, midnightIn, minuteOf, weekdayShort } from "../../../lib/desk/format";
import { useSportName } from "../../../lib/sportNames";
import { color, radius, space, elevation, font } from "../../../lib/theme";

/**
 * Reception calendar on a phone (B4). A time column that stays put, court columns that scroll sideways (names kept
 * above them), and each state told by word and marker: "Free +", "▲ Walk-in", "● App", "◐ On hold", "▨ Closed".
 * Tapping a free period starts a booking already filled in with that court and time; the database decides when it
 * is sent. Clubs with many courts can switch to "Courts", one line per court (what is on now, next free time).
 * Re-read every 60 s while open and on pull; and as soon as desk_day_version changes (draft 0143, polled every 3 s while
 * this screen is in front and the app is active). Opening hours come from club_hours_on (several periods a day, closed
 * dates): free periods are offered only inside them; the database still decides.
 */
const SLOT_H = 44, GUTTER = 56, MIN_COL = 128, PAST_DAYS = 7, AHEAD_DAYS = 60;

export default function Calendar() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const { width } = useWindowDimensions();
  const sportLabel = useSportName();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const c = info.data?.kind === "ok" ? info.data.value : null;
  const tz = c?.club.timezone ?? "Asia/Beirut";
  const [day, setDay, today] = useFollowingDay(tz, null, true);   // date rollover: follows midnight (12 Dec)
  useMinuteTick();   // WS6: card states and "now" move on while the screen stays open
  const [sport, setSport] = useState<string | null>(null);
  const [courtId, setCourtId] = useState<string | null>(null);   // filters: changing the day keeps sport, court and view;
  // choosing a sport clears a single-court filter (the court may not be of that sport); "All sports" clears both
  const [view, setView] = useState<"grid" | "courts" | "list">("grid");
  const from = midnightIn(day, tz).toISOString(), to = midnightIn(addDays(day, 1), tz).toISOString();
  const q = useQuery({ queryKey: deskKey(d, "day", day), enabled: !!c, queryFn: () => d.source.day(club.club_id, from, to), refetchInterval: 60_000 });
  const hoursQ = useQuery({ queryKey: deskKey(d, "hours", day), enabled: !!c, queryFn: () => d.source.hoursOn(club.club_id, day, day), staleTime: 5 * 60_000 });
  const hours = hoursQ.data?.kind === "ok" ? hoursFor(hoursQ.data.value, day) : null;
  const hoursUnknown = !!c && !hoursQ.isLoading && hoursQ.data?.kind !== "ok";
  // arrivals and no-shows registered at the desk (desk_marks), so a card says Arrived / Played rather than guessing
  const marksQ = useQuery({ queryKey: deskKey(d, "marks", day), enabled: !!c, queryFn: () => d.source.marks(club.club_id, from, to), refetchInterval: 60_000 });
  const marks = useMemo(() => new Map((marksQ.data?.kind === "ok" ? marksQ.data.value : []).map((m) => [m.booking_id, m] as const)), [marksQ.data]);
  useLiveDay(d.source, club.club_id, from, to, () => { void q.refetch(); void hoursQ.refetch(); void marksQ.refetch(); }, undefined, d.account ?? "sample", () => d.onRefusal("forbidden"));
  const pull = usePullRefresh(() => Promise.all([q.refetch(), hoursQ.refetch(), marksQ.refetch()]));
  // Reopen a closure (any staff of the club, as closing; the database decides): asks first, then removes exactly that block and
  // reads the day again. A lost answer is never "not saved": the calendar re-read shows what happened.
  // 15 Dec (WS6): a closure opens its details screen (court, date, time, reason, weekly or not), read afresh; Reopen is
  // there, with its confirmation. Identifying the closure in full first keeps a mistaken tap on a small cell harmless.
  const reopen = (cell: Cell) => router.push({ pathname: "/desk/closure", params: { id: cell.block!.id } });
  useEffect(() => { if (q.data?.kind === "error") d.onRefusal(q.data.message); }, [q.data]);   // eslint-disable-line react-hooks/exhaustive-deps

  // WS4: a week back and 60 days ahead; the strip scrolls and "More" opens the whole window at once
  const days: Day[] = useMemo(() => Array.from({ length: PAST_DAYS + 1 + AHEAD_DAYS }, (_, i) => {
    const k = addDays(today, i - PAST_DAYS);
    return { key: k, weekday: k === today ? "Today" : weekdayShort(k), day: String(Number(k.slice(8))), a11y: k === today ? `Today, ${dayLabel(k)}` : dayLabel(k) };
  }), [today]);
  // the list view's two flags, read only while it is shown
  const outsideQ = useQuery({ queryKey: deskKey(d, "outside-hours"), enabled: !!c && view === "list", queryFn: () => d.source.outsideHours(club.club_id), staleTime: 5 * 60_000 });
  const propQ = useQuery({ queryKey: deskKey(d, "desk-proposals"), enabled: !!c && view === "list", queryFn: () => d.source.deskProposals(club.club_id), refetchInterval: 60_000 });
  const outsideIds = useMemo(() => outsideQ.data?.kind === "ok" ? new Set(outsideQ.data.value.map((r) => r.booking_id)) : null, [outsideQ.data]);
  // the list's payment words and customer names: club_money_day of this club day (receptionist and up; the server decides)
  const moneyQ = useQuery({ queryKey: deskKey(d, "money", day), enabled: !!c && view === "list" && offers(club.rank, "money_record"), queryFn: () => d.source.moneyDay(club.club_id, day), refetchInterval: 60_000 });
  const moneyMap = useMemo(() => moneyQ.data?.kind === "ok" ? new Map(moneyQ.data.value.map((r) => [r.booking_id, r] as const)) : null, [moneyQ.data]);
  // WS11 (24 Dec): the day's cancelled bookings, as the website's List (desk_cancelled_bookings; any staff of the club).
  // desk_bookings returns active bookings only, so without this read the List's "Show cancelled" never had live rows.
  // A failed read says so; the active bookings are unaffected.
  const cancelledQ = useQuery({ queryKey: deskKey(d, "cancelled", day), enabled: !!c && view === "list", queryFn: () => d.source.cancelledDay(club.club_id, from, to), refetchInterval: 60_000 });
  const propIds = useMemo(() => propQ.data?.kind === "ok" ? new Set(propQ.data.value.filter((p) => p.status === "open" && Date.parse(p.expires_at) > Date.now()).map((p) => p.booking_id)) : null, [propQ.data]);

  if (!c) return info.isLoading || !info.data ? <Loading label="Opening the calendar" />
    : <ClubReadFailed read={info.data && info.data.kind !== "ok" ? info.data : undefined} onRetry={() => info.refetch()} />;
  const sports = [...new Set(c.courts.map((k) => k.sport))];
  const courts = filterCourts(c.courts, sport, courtId);
  const nowMin = day === today ? minuteOf(Date.now(), day, tz) : day < today ? 1440 : -1;
  const bookings = q.data?.kind === "ok" ? q.data.value.bookings : [];
  const cancelledRows = cancelledQ.data?.kind === "ok" ? cancelledQ.data.value : [];
  const listBookings = mergeCancelled(bookings, cancelledRows);
  const blocks = q.data?.kind === "ok" ? q.data.value.blocks : [];
  const [open, close] = dayEnvelope(c.club, hours);
  const colW = Math.max(MIN_COL, Math.floor((width - GUTTER - space.sm) / Math.min(Math.max(courts.length, 1), 2.6)));
  const startWalkIn = (cell: Cell) => router.push({ pathname: "/desk/walk-in", params: { court: cell.court_id, start: atMinute(day, cell.start, tz).toISOString() } });

  return (
    <View style={{ flex: 1 }} testID="desk-calendar">
      {d.useSample ? <SampleBanner /> : null}
      <View style={{ backgroundColor: color.card, borderBottomWidth: 1, borderBottomColor: color.line, paddingBottom: space.sm }}>
        <DateStrip days={days} selected={day} onSelect={setDay} more windowNote="A week back and 60 days ahead" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}>
          <Chip label="All sports" selected={!sport} onPress={() => { setSport(null); setCourtId(null); }} />
          {sports.map((s) => <Chip key={s} label={sportLabel(s)} selected={sport === s} onPress={() => { setSport(s); setCourtId(null); }} />)}
          {courtId ? <Chip label={`Only ${c.courts.find((k) => k.id === courtId)?.name ?? "court"} ✕`} selected onPress={() => setCourtId(null)} /> : null}
        </ScrollView>
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm }}>
          <Segmented options={[{ key: "grid", label: "Time grid" }, { key: "list", label: "List" }, { key: "courts", label: `Courts (${courts.length})` }]} value={view} onChange={setView} />
        </View>
      </View>
      {hours?.kind === "closed" ? (
        <View style={st.notice} accessibilityRole="text"><Text variant="strong">{hours.note ? `Closed this day: ${hours.note}` : "Closed this day"}</Text><Text variant="caption">Bookings already made still show. Nothing new can be booked.</Text></View>
      ) : hoursUnknown && hoursQ.data?.kind !== "unavailable" ? (
        <View style={st.notice} accessibilityRole="text"><Text variant="caption">Couldn't read this day's opening hours. The times shown use the club's usual hours; the database refuses any time outside the real ones.</Text></View>
      ) : null}
      {c.courts.length === 0 ? (
        <View style={{ padding: space.lg }}><Text variant="strong">No courts yet</Text><Text variant="secondary">Add courts on the website (Club settings) to start taking bookings.</Text></View>
      ) : q.isLoading ? <Loading label="Reading the day" /> : q.data?.kind !== "ok" ? (
        <View style={{ padding: space.lg, gap: space.sm }}><Text variant="strong">Couldn't read this day</Text><Text variant="secondary">Pull down to try again. Nothing on this screen is invented while offline.</Text></View>
      ) : view === "list" ? (
        <>
        {cancelledQ.data && cancelledQ.data.kind !== "ok" ? <View style={st.notice} accessibilityRole="text" testID="day-list-cancelled-unread"><Text variant="caption">Couldn't read this day's cancelled bookings. Pull down to try again.</Text></View> : null}
        <DayList bookings={listBookings.filter((b) => courts.some((k) => k.id === b.court_id))} courts={c.courts} marks={marks} tz={tz} outside={outsideIds} proposals={propIds}
          money={moneyMap} moneyState={!offers(club.rank, "money_record") ? "hidden" : moneyMap ? "ok" : "unread"} isToday={day === today}
          refreshing={pull.refreshing} onRefresh={() => { pull.onRefresh(); void moneyQ.refetch(); void cancelledQ.refetch(); }} readAt={q.dataUpdatedAt || null}
          onOpen={(b) => router.push({ pathname: "/desk/booking/[id]", params: { id: b.id, start: b.start_at } })} />
        </>
      ) : view === "courts" ? (
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
          {courts.map((k) => {
            const sm = summarise(courtDay(c.club, k, bookings, blocks, nowMin, hours), k, nowMin);
            const nowWord = sm.now ? sm.now.kind === "free" ? "○ Free now" : sm.now.kind === "closed" ? "▨ Closed now" : sm.now.kind === "hold" ? "◐ On hold now" : `● In use until ${hm(sm.now.end)}` : day === today ? "Closed now (outside hours)" : "";
            return (
              <Pressable key={k.id} onPress={() => { setCourtId(k.id); setView("grid"); }} accessibilityRole="button"
                accessibilityLabel={`${k.name}, ${sportLabel(k.sport)}. ${nowWord}. ${sm.booked} booked, ${sm.free} free periods left${sm.nextFree !== null ? `, next free ${hm(sm.nextFree)}` : ""}. Open its time grid.`}
                style={st.courtRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="strong" numberOfLines={2}>{k.name}</Text>
                  <Text variant="caption">{sportLabel(k.sport)} · {sm.booked} booked · {sm.free} free left</Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 2 }}>
                  <Text variant="label" style={{ color: sm.now?.kind === "free" ? color.cedarDeep : color.ink }}>{nowWord}</Text>
                  {sm.nextFree !== null ? <Text variant="caption">Next free {hm(sm.nextFree)}</Text> : <Text variant="caption">Full</Text>}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <Grid courts={courts} cells={courts.map((k) => courtDay(c.club, k, bookings, blocks, nowMin, hours))} open={open} close={close} slot={c.club.slot_minutes} colW={colW} nowMin={nowMin} tz={tz} marks={marks}
          refreshing={pull.refreshing} onRefresh={pull.onRefresh} onFree={startWalkIn} onClosed={offers(club.rank, "close_court") ? reopen : undefined} onBooking={(id) => router.push({ pathname: "/desk/booking/[id]", params: { id, start: bookings.find((x) => x.id === id)?.start_at ?? "" } })} />
      )}
    </View>
  );
}

function Grid({ courts, cells, open, close, slot, colW, nowMin, tz, marks, refreshing, onRefresh, onFree, onClosed, onBooking }: {
  courts: { id: string; name: string; sport: string }[]; cells: Cell[][]; open: number; close: number; slot: number; colW: number; nowMin: number; tz: string;
  marks: Map<string, DeskMark>;
  refreshing: boolean; onRefresh: () => void; onFree: (c: Cell) => void; onClosed?: (c: Cell, courtName: string) => void; onBooking: (id: string) => void;
}) {
  const head = useRef<ScrollViewInstance | null>(null);
  const px = (min: number) => ((min - open) / slot) * SLOT_H;
  const height = px(close);
  const ticks = [] as number[];
  for (let m = open; m < close; m += 60) ticks.push(m);
  const vertical = useRef<ScrollViewInstance | null>(null);
  // open on the current time (or the first booking) rather than at opening hour
  useEffect(() => { const t = nowMin > open && nowMin < close ? px(nowMin) - 2 * SLOT_H : 0; setTimeout(() => vertical.current?.scrollTo({ y: Math.max(0, t), animated: false }), 0); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ScrollView ref={vertical} stickyHeaderIndices={[0]} contentContainerStyle={{ paddingBottom: space.xxxl }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View style={{ flexDirection: "row", backgroundColor: color.ground, borderBottomWidth: 1, borderBottomColor: color.line }}>
        <View style={{ width: GUTTER }} />
        <ScrollView ref={head} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false}>
          {courts.map((k) => (
            <View key={k.id} style={{ width: colW, paddingHorizontal: 6, paddingVertical: space.sm }} accessibilityRole="header">
              <Text variant="label" numberOfLines={2}>{k.name}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: GUTTER, height }}>
          {ticks.map((m) => <Text key={m} variant="caption" style={{ position: "absolute", top: px(m) - 2, right: 8 }}>{hm(m)}</Text>)}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator onScroll={(e) => head.current?.scrollTo({ x: e.nativeEvent.contentOffset.x, animated: false })} scrollEventThrottle={16}>
          {courts.map((k, i) => (
            <View key={k.id} style={{ width: colW, height, borderLeftWidth: 1, borderLeftColor: color.line }}>
              {ticks.map((m) => <View key={m} style={{ position: "absolute", top: px(m), left: 0, right: 0, height: 1, backgroundColor: color.line }} />)}
              {cells[i].map((cell) => <CellView key={`${cell.kind}-${cell.start}`} cell={cell} courtName={k.name} tz={tz} marks={marks} top={px(cell.start)} h={px(cell.end) - px(cell.start)} onFree={onFree} onClosed={onClosed} onBooking={onBooking} />)}
            </View>
          ))}
        </ScrollView>
      </View>
      {nowMin > open && nowMin < close ? (
        <View pointerEvents="none" style={{ position: "absolute", left: GUTTER - 6, right: 0, top: px(nowMin) + 41, height: 2, backgroundColor: color.cedar }} accessibilityLabel={`Now, ${hm(nowMin)}`} />
      ) : null}
    </ScrollView>
  );
}

function CellView({ cell, courtName, tz, marks, top, h, onFree, onClosed, onBooking }: { cell: Cell; courtName: string; tz: string; marks: Map<string, DeskMark>; top: number; h: number; onFree: (c: Cell) => void; onClosed?: (c: Cell, courtName: string) => void; onBooking: (id: string) => void }) {
  const box = { position: "absolute" as const, top: top + 2, height: h - 4, left: 4, right: 4 };
  if (cell.kind === "free") {
    const label = cellLabel(cell, courtName, tz);
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={cell.past ? label : `${label}. Book this time`} disabled={cell.past} onPress={() => onFree(cell)} testID={`free-${hm(cell.start)}`}
        style={({ pressed }) => [box, st.free, cell.past && st.past, pressed && { backgroundColor: color.cedarSoft }]}>
        {!cell.past ? <View style={st.freeInner}><Icon name="plus" size={14} color={color.cedarDeep} /><Text variant="caption" style={{ color: color.cedarDeep }}>{hm(cell.start)}</Text></View> : null}
      </Pressable>
    );
  }
  if (cell.kind === "closed") {
    // review 10 Dec: no fading; a closure is told by its hatched ink edge and the word, readable whether past or not
    const body = (
      <>
        <Text variant="caption" style={st.closedTitle} numberOfLines={1}>▨ Closed</Text>
        {h > 50 && (cell.block?.reason || cell.reason) ? <Text variant="caption" style={{ color: color.ink }} numberOfLines={2}>{cell.block?.reason ?? cell.reason}</Text> : null}
      </>
    );
    // 14 Dec (WS4/WS5 Journey A): a court closure (a block, not the opening hours) can be reopened from the phone by any staff
    // of the club, as on the website (Paul 14 Dec). Closed hours and closed dates are changed in Hours & closures.
    if (cell.block && !cell.past && onClosed) {
      // 15 Dec (WS6): a visible cue that this closure opens (chevron on the title line, "Details" when there is room; it fits at the largest text)
      const tappable = (
        <>
          <View style={st.closedRow}>
            <Text variant="caption" style={[st.closedTitle, { flex: 1 }]} numberOfLines={1}>▨ Closed</Text>
            <Text style={st.closedMore} accessible={false}>›</Text>
          </View>
          {h > 50 && cell.block.reason ? <Text variant="caption" style={{ color: color.ink }} numberOfLines={h > 90 ? 2 : 1}>{cell.block.reason}</Text> : null}
          {h > 70 ? <Text variant="caption" style={st.closedHint} numberOfLines={1}>Details</Text> : null}
        </>
      );
      return (
        <Pressable accessibilityRole="button" accessibilityLabel={`${cellLabel(cell, courtName, tz)}. Closure details`} accessibilityHint={tr("Shows the closure; you can reopen the time from there")}
                   onPress={() => onClosed(cell, courtName)}
                   style={({ pressed }) => [box, st.closed, pressed && { opacity: 0.8 }]} testID={`closed-${hm(cell.start)}`}>{tappable}</Pressable>
      );
    }
    return (
      <View accessible accessibilityLabel={cellLabel(cell, courtName, tz)} style={[box, st.closed]} testID={`closed-${hm(cell.start)}`}>{body}</View>
    );
  }
  const b = cell.booking!;
  const who = b.guest_name?.trim() || (b.player_id ? "App player" : "Booking");
  const state = bookingState(b, marks.get(b.id), Date.now());
  const look = CARD[state];
  const source = b.source === "desk" ? "Walk-in" : "App";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${courtName}, ${hm(cell.start)} to ${hm(cell.end)}, ${STATE_A11Y(state)}, ${who}, ${source.toLowerCase()}. Open the booking`}
      onPress={() => onBooking(b.id)} testID={`booking-${state}-${hm(cell.start)}`}
      style={({ pressed }) => [box, st.card, look.box, pressed && { opacity: 0.85 }]}>
      <Text variant="caption" numberOfLines={1} style={[st.cardTime, { color: look.fg }]}>{hm(cell.start)}–{hm(cell.end)}</Text>
      <Text variant="caption" numberOfLines={h > 70 ? 2 : 1} style={[st.cardWho, { color: look.fg }]}>{who}</Text>
      {h > 56 ? <Text variant="caption" numberOfLines={1} style={[st.cardState, { color: look.fg }]}>{stateText(state)}{h > 90 ? ` · ${tr(source)}` : ""}</Text> : null}
    </Pressable>
  );
}

const STATE_A11Y = (k: BookingStateKey) => stateText(k).slice(2).toLowerCase();

/** Review 10 Dec: never faded; text contrast 9.9–18.5:1, except No-show 5.9:1 and Cancelled 5.7:1 (semibold 12–13 pt, above AA 4.5:1);
 *  each state differs by fill, edge AND word, so none depends on colour. */
const CARD: Record<BookingStateKey, { box: object; fg: string }> = {
  confirmed: { box: { backgroundColor: color.cedar }, fg: color.onDark },                                                     // white on emerald 12.2:1
  arrived: { box: { backgroundColor: color.cedarSoft, borderWidth: 2, borderColor: color.cedarDeep }, fg: color.cedarDeep },  // 9.6:1
  played: { box: { backgroundColor: color.card, borderWidth: 2, borderColor: color.cedarDeep }, fg: color.ink },              // 18:1
  completed: { box: { backgroundColor: color.card, borderWidth: 1, borderColor: color.ink, borderLeftWidth: 6 }, fg: color.ink },
  ended: { box: { backgroundColor: color.ground, borderWidth: 1, borderColor: color.muted, borderStyle: "dashed" }, fg: color.ink },
  no_show: { box: { backgroundColor: color.booked }, fg: color.onDark },                                                      // white on #6B6455 5.9:1
  hold: { box: { backgroundColor: color.warnSoft, borderWidth: 2, borderColor: color.warnInk, borderStyle: "dashed" }, fg: color.ink },
  cancelled: { box: { backgroundColor: color.dangerSoft }, fg: color.danger },
};

const st = StyleSheet.create({
  notice: { marginHorizontal: space.lg, marginTop: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, backgroundColor: color.card, gap: 2, ...elevation.card },
  free: { borderRadius: radius.sm, borderWidth: 1, borderColor: color.line, backgroundColor: color.card, justifyContent: "center", ...elevation.card },
  freeInner: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6 },
  card: { borderRadius: radius.sm, padding: 6, gap: 1 },
  cardTime: { fontFamily: font.bold, fontSize: 13, lineHeight: 17 },
  cardWho: { fontFamily: font.semibold, fontSize: 13, lineHeight: 17 },
  cardState: { fontFamily: font.semibold, fontSize: 12, lineHeight: 16 },
  closed: { borderRadius: radius.sm, backgroundColor: color.track, borderLeftWidth: 6, borderLeftColor: color.ink, padding: 6 },
  closedTitle: { color: color.ink, fontFamily: font.bold, fontSize: 13, lineHeight: 17 },
  closedRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  closedMore: { color: color.emInk, fontFamily: font.bold, fontSize: 18, lineHeight: 18 },
  closedHint: { color: color.emInk, fontFamily: font.semibold },
  past: { opacity: 0.5 },
  courtRow: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: color.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, padding: space.md, minHeight: 64, ...elevation.card },
});


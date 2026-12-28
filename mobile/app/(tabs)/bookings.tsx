import { tr, caps } from "../../lib/i18n";
import { ProposalsBanner } from "../../components/ProposalsBanner";
import { useMinuteTick } from "../../lib/days";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { usePullRefresh } from "../../lib/pullRefresh";
import { PendingReservationBanner } from "../../components/PendingReservation";
import { router } from "expo-router";
import { formatInTimeZone } from "date-fns-tz";
import { hhmm } from "@shared/time";
import { useSession } from "../../lib/session";
import { courtLine, rowStatus, splitAgenda, useAgenda, useCourtTerms, type AgendaRow, type RowTone } from "../../lib/bookings";
import { Text } from "../../components/Text";
import { Chip } from "../../components/Chip";
import { Button } from "../../components/Button";
import { ScreenTitle } from "../../components/ScreenTitle";
import { Segmented } from "../../components/Segmented";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { Icon } from "../../components/Icon";
import { color, elevation, font, radius, space, TOUCH } from "../../lib/theme";

type View_ = "upcoming" | "past";
type Filter = "all" | "booking" | "match";

/** Upcoming rows grouped by week (Monday first, Beirut time): This week, Next week, Later. */
export function weekGroups(rows: AgendaRow[], now = Date.now()) {
  const tz = "Asia/Beirut";
  const day = (ms: number) => Date.parse(`${formatInTimeZone(new Date(ms), tz, "yyyy-MM-dd")}T00:00:00Z`);
  const today = day(now);
  const weekday = (Number(formatInTimeZone(new Date(now), tz, "i")) + 6) % 7;   // 0 = Monday
  const nextMonday = today + (7 - weekday) * 864e5;
  const groups: { title: string; rows: AgendaRow[] }[] = [{ title: "This week", rows: [] }, { title: "Next week", rows: [] }, { title: "Later", rows: [] }];
  for (const r of rows) {
    const d = day(Date.parse(r.start_at));
    groups[d < nextMonday ? 0 : d < nextMonday + 7 * 864e5 ? 1 : 2].rows.push(r);
  }
  return groups.filter((g) => g.rows.length > 0);
}

/**
 * Bookings, option A (approved 4 Dec): one chronological agenda of the player's courts and games, from my_agenda (the
 * same list the website shows). Upcoming / Past and cancelled, filtered All / Courts / Games. Upcoming soonest first,
 * grouped by week; past most recent first.
 */
/** Up to this text scale the four booking filters share one row; above it they wrap (nothing is cut). */
const ONE_ROW_MAX_SCALE = 1.2;

export default function Bookings() {
  useMinuteTick();   // WS6: upcoming/past grouping follows the clock while open
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const q = useAgenda(signedIn);
  const pull = usePullRefresh(() => q.refetch());
  // Upcoming court bookings carry their club's terms (price, how to pay, free cancellation), as on the website.
  const courtIds = (q.data ? splitAgenda(q.data).upcoming : []).filter((r) => r.kind === "booking").map((r) => r.id);
  const terms = useCourtTerms(courtIds);
  const [view, setView] = useState<View_>("upcoming");
  const [filter, setFilter] = useState<Filter>("all");
  const oneRow = useWindowDimensions().fontScale <= ONE_ROW_MAX_SCALE;

  if (session.status === "loading") return <Loading label="Checking sign-in" />;
  if (!signedIn) return <SignInPrompt title="Bookings" body="Sign in to see your courts and games." />;
  // Offline before the first answer: React Query pauses the read and resumes it on reconnect (Games, #141).
  if (q.isPending && q.fetchStatus === "paused") return <Empty title="You're offline" body="Connect to the internet to see your bookings." />;
  if (q.isPending) return <Loading label="Loading your bookings" />;
  // Only a first load that failed is an error page. A refresh that fails keeps the list the player already has
  // (React Query keeps the data) and says it is not current, as Games does (overnight audit, 30 Nov).
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const stale = q.isError ? `Couldn't refresh · bookings as of ${clock(q.dataUpdatedAt)}` : null;

  const { upcoming, past } = splitAgenda(q.data.filter((r) => filter === "all" || r.kind === filter));
  const shown = view === "upcoming" ? upcoming : past;
  const now = Date.now();
  const what = filter === "booking" ? "court bookings" : filter === "match" ? "games" : "bookings or games";

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
    >
      <ScreenTitle title="Bookings" />
      <PendingReservationBanner />
      <ProposalsBanner />
      <Segmented options={[{ key: "upcoming", label: "Upcoming" }, { key: "past", label: "Past and cancelled" }]} value={view} onChange={setView} />
      {/* Paul 26 Dec: the four on one row while the text size allows (narrower chips sharing the width); larger text wraps */}
      <View style={[styles.filters, oneRow && styles.oneRow]} testID="bookings-filters">
        <View style={[styles.filters, oneRow && styles.oneRowGroup]} accessibilityRole="radiogroup" accessibilityLabel={tr("Show")}>
          {([["all", "All"], ["booking", "Courts"], ["match", "Games"]] as const).map(([k, label]) => (
            <Chip key={k} label={label} role="radio" selected={filter === k} onPress={() => setFilter(k)} testID={`filter-${k}`} style={oneRow ? styles.rowChip : undefined} />
          ))}
        </View>
        {/* UX 26 Dec: Lessons beside the filters. Lessons keep their own screen (/my-lessons, with their history): this
            opens it, so they are found with the rest of the player's activity without new server work */}
        {/* Paul 26 Dec (A9): Lessons opens its own screen, so it is a link (arrow, never a selected state), not a filter */}
        <Pressable accessibilityRole="link" accessibilityLabel={tr("Lessons, opens My lessons")} onPress={() => router.push("/my-lessons")} testID="bookings-lessons"
          style={({ pressed }) => [styles.lessonsLink, oneRow && styles.rowChip, pressed && { backgroundColor: color.pressed }]}>
          <Icon name="coach" size={16} color={color.cedarDeep} />
          <Text style={styles.lessonsText}>Lessons</Text>
          <Icon name="chevronRight" size={14} color={color.cedarDeep} />
        </Pressable>
      </View>
      {stale ? <Text variant="caption" style={{ color: color.danger }} accessibilityLiveRegion="polite" testID="stale-note">{stale}</Text> : null}
      {shown.length === 0 ? (
        view === "upcoming" ? (
          // UX 26 Dec: an icon, one heading, one action; no paragraph repeating the title
          filter === "match"
            ? <Empty icon="players" title="No games coming up" action="Find a game" onAction={() => router.navigate("/games")} />
            : <Empty icon="calendar" title={`No upcoming ${what}`} action="Find a court" onAction={() => router.navigate("/courts")} />
        ) : (
          <Empty icon="calendar" title={`No past ${what}`} />
        )
      ) : view === "upcoming" ? (
        <>
          {weekGroups(shown).map((g) => (
            <View key={g.title} style={styles.group}>
              <Text variant="eyebrow">{g.title}</Text>
              {g.rows.map((r) => <Row key={`${r.kind}-${r.id}`} r={r} line={r.kind === "booking" ? courtLine(r, terms.data?.[r.id], now) : null} />)}
            </View>
          ))}
          <Button label="Book another court" variant="secondary" onPress={() => router.navigate("/courts")} />
        </>
      ) : (
        <View style={styles.group}>
          {shown.map((r) => <Row key={`${r.kind}-${r.id}`} r={r} past />)}
        </View>
      )}
    </ScrollView>
  );
}

/** One agenda card: a date block, what it is (COURT · Padel 1 or GAME), the time, the club, and the status in words. */
export function Row({ r, past = false, now, line = null }: { r: AgendaRow; past?: boolean; now?: number; line?: string | null }) {
  const tz = r.timezone;
  const start = new Date(r.start_at);
  const date = formatInTimeZone(start, tz, "EEE d MMM");
  const time = `${hhmm(r.start_at, tz)}${r.end_at ? ` to ${hhmm(r.end_at, tz)}` : ""}`;
  const status = rowStatus(r, now);
  const tone = TONE[status.tone];
  const what = r.kind === "match" ? "Game" : ["Court", r.title].filter(Boolean).join(" · ");
  const place = r.kind === "match" && r.title ? `${r.club_name} · ${r.title}` : r.club_name;
  const label = [date, time, what, place, line, status.label].filter(Boolean).join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={r.kind === "match" ? "Opens the game" : "Opens the booking"}
      onPress={() => r.kind === "match"
        ? router.push({ pathname: "/game/[id]", params: { id: r.id } })
        : router.push({ pathname: "/booking/[id]", params: { id: r.id } })}
      style={({ pressed }) => [styles.row, past && styles.rowPast, pressed && { opacity: 0.85 }]}
    >
      <View testID="row-edge" style={[styles.block, { backgroundColor: tone.edge }]}>
        <Text style={[styles.blockDay, { color: tone.date }]}>{caps(formatInTimeZone(start, tz, "EEE"))}</Text>
        <Text style={[styles.blockNum, { color: tone.date }]}>{formatInTimeZone(start, tz, "d")}</Text>
        <Text style={[styles.blockMon, { color: tone.date }]}>{caps(formatInTimeZone(start, tz, "MMM"))}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.overline} noTranslate>{caps(what)}</Text>
        {/* No line limits: times and club names wrap in full at the largest text sizes (F2). */}
        <Text style={styles.time}>{time}</Text>
        <Text variant="secondary">{place}</Text>
        {line ? <Text style={styles.terms} testID="row-terms">{line}</Text> : null}
      </View>
      <View testID="row-status" style={[styles.chip, { backgroundColor: tone.fill }]}>
        <Text style={[styles.chipText, { color: tone.text }]}>{status.label}</Text>
      </View>
    </Pressable>
  );
}

/**
 * Colour per state; the word in the chip always says the same thing. Date block: emerald for what is on, the
 * Requested tint while the organiser decides, neutral for past and cancelled. Red appears only as the Cancelled
 * pill's text (#CC0000 on its tint), never as a fill (design standards v1).
 */
export const TONE: Record<RowTone, { edge: string; date: string; fill: string; text: string }> = {
  confirmed: { edge: color.cedar, date: color.onDark, fill: color.cedarSoft, text: color.cedarDeep },
  waiting: { edge: color.requestedSoft, date: color.requestedInk, fill: color.requestedSoft, text: color.requestedInk },
  cancelled: { edge: color.ground, date: color.muted, fill: color.cancelledSoft, text: color.redInk },
  past: { edge: color.ground, date: color.muted, fill: color.ground, text: color.muted },
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, paddingTop: 0, gap: space.lg, paddingBottom: 40 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  oneRow: { flexWrap: "nowrap" },
  oneRowGroup: { flexWrap: "nowrap", flexGrow: 3, flexShrink: 1 },
  rowChip: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 10 },
  lessonsLink: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: TOUCH, paddingHorizontal: 14, borderRadius: radius.chip, borderWidth: 1, borderColor: color.line2, backgroundColor: color.card },
  lessonsText: { fontFamily: font.semibold, fontSize: 15, color: color.cedarDeep },
  group: { gap: space.md },
  row: {
    flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, minHeight: 76,
    backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card,
  },
  rowPast: { backgroundColor: color.surface2 },
  block: { width: 56, paddingVertical: space.sm, borderRadius: radius.md, alignItems: "center", alignSelf: "flex-start" },
  blockDay: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 0.6 },
  blockNum: { fontFamily: font.semibold, fontSize: 22, lineHeight: 26 },
  blockMon: { fontFamily: font.medium, fontSize: 12 },
  overline: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 0.9, color: color.muted },
  time: { fontFamily: font.score, fontSize: 17, color: color.ink },
  terms: { fontFamily: font.medium, fontSize: 13, lineHeight: 18, color: color.cedarDeep, marginTop: 2 },
  chip: { borderRadius: radius.statusPill, paddingHorizontal: 8, paddingVertical: 3, maxWidth: "40%" },
  chipText: { fontFamily: font.semibold, fontSize: 12, textAlign: "center" },
});

/** "HH:MM" of a past successful read, on the phone's clock (as the Games list's "games as of"). */
function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

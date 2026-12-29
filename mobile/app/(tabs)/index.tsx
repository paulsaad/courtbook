import { tr, caps, trList, trParts, isArabic } from "../../lib/i18n";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { usePullRefresh } from "../../lib/pullRefresh";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatInTimeZone } from "date-fns-tz";
import { hhmm } from "@shared/time";
import { useOnNewDay, useToday } from "../../lib/days";
import { Text } from "../../components/Text";
import { HomeBrand } from "../../components/Brand";
import { HomeHeaderIcons } from "../../components/ActivityBell";
import { Chip } from "../../components/Chip";
import { Icon, type IconName } from "../../components/Icon";
import { Ticket, TicketPill } from "../../components/Ticket";
import { ClubLogo } from "../../components/ClubLogo";
import { SportMark } from "../../components/SportMark";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/StateView";
import { PendingReservationBanner } from "../../components/PendingReservation";
import { AreasQuestionCard, YourClubsRow } from "../../components/HomeExtras";
import { useSession } from "../../lib/session";
import { splitAgenda, useAgenda } from "../../lib/bookings";
import { BEIRUT } from "../../lib/queries";
import { freeToday, useHomeDirectory } from "../../lib/clubDirectory";

import { usePlayingPrefs } from "../../lib/playing";
import { useAreas, useOpenGames } from "../../lib/games";
import { DEFAULT_FILTERS } from "../../lib/gameFilters";
import { boardCard } from "../../lib/gameFormat";
import { areaLabel } from "../../components/game/AreaSheet";
import { color, font, radius, space, elevation } from "../../lib/theme";
import { useSportName } from "../../lib/sportNames";

/**
 * Home (approved 4 Dec): the MatchSlot header (standalone emblem, name, slogan), then Book a court, Find a coach and the
 * player's areas, Up next, and games that need players. Everything shown is read from the database: the sports offered
 * are the ones with free courts today, the next booking comes from my_agenda, the games from open_matches().
 * Activity lives in Profile (the unread badge is on the Profile tab).
 */
/** Home shows the first four sports with free courts today and a "+N" chip for the rest (all in place, wrapping). */
const SPORTS_FIRST = 4;

function QuickTile({ icon, title, sub, label, onPress, testID }: { icon: React.ReactNode; title: string; sub?: string; label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID}
               style={({ pressed }) => [styles.tile, pressed && { backgroundColor: color.pressed }]}>
      {icon}
      <View style={{ flexShrink: 1 }}>
        {sub ? <Text style={styles.tileSub}>{sub}</Text> : null}
        <Text style={styles.tileTitle}>{title}</Text>
      </View>
    </Pressable>
  );
}

/** A+ Home action (shared spec §5): a tinted icon tile above the words; the three sit in one row and wrap at large text. */
function ActionTile({ icon, title, label, onPress, testID }: { icon: IconName; title: string; label: string; onPress: () => void; testID: string }) {
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID}
               style={({ pressed }) => [styles.action, pressed && { backgroundColor: color.pressed }, pressed && styles.pressedScale]}>
      <View style={styles.actionIcon}><Icon name={icon} size={18} color={color.cedar} /></View>
      {/* Paul 26 Dec: each on one line beside its icon; at large text the words may wrap (never cut) */}
      <Text style={styles.actionTitle} numberOfLines={fontScale > 1.3 ? undefined : 1} adjustsFontSizeToFit={fontScale <= 1.3} minimumFontScale={0.85}>{title}</Text>
    </Pressable>
  );
}

/** "Good morning / afternoon / evening" by the clock in Beirut. */
function greeting(now: Date): string {
  const h = Number(formatInTimeZone(now, BEIRUT, "H"));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function AreasTile({ userId }: { userId: string }) {
  const prefs = usePlayingPrefs(userId);
  const govs = useAreas({ signedIn: true });
  if (prefs.data === null) return null;   // the server has no saved areas (before 0088): nothing to show
  const names = (prefs.data?.areas ?? []).map((a) => a.label ?? areaLabel(govs.data, a.governorate, a.district));
  // UX 26 Dec: one compact line (pin, the areas, Change) that opens the same area flow; it was a large tile
  return (
    <Pressable testID="home-areas" accessibilityRole="button" onPress={() => router.push("/areas")}
               accessibilityLabel={names.length ? `${tr("Your areas")}: ${names.map(tr).join("، ")}. ${tr("Change")}` : tr("Choose your playing areas")}
               style={({ pressed }) => [styles.areaLine, pressed && { opacity: 0.7 }]}>
      <Icon name="pin" size={18} color={color.cedar} />
      <Text style={styles.areaText} numberOfLines={1}>{names.length ? names.join(", ") : "Choose your playing areas"}</Text>
      <Text style={styles.link}>{names.length ? "Change" : "Choose"}</Text>
    </Pressable>
  );
}

function UpNext({ row }: { row: { id: string; start_at: string; end_at: string | null; timezone: string; club_name: string; title: string | null } }) {
  const tz = row.timezone;
  const at = new Date(row.start_at);
  // A+ (shared spec §5): the next booking is the same ticket as the confirmation and My bookings
  return (
    <Pressable accessibilityRole="button" accessibilityHint={tr("Opens the booking")} testID="home-next-booking"
               onPress={() => router.push({ pathname: "/booking/[id]", params: { id: row.id } })}
               style={({ pressed }) => [pressed && { opacity: 0.9 }]}>
      <Ticket date={formatInTimeZone(at, tz, "EEEE d MMMM")} start={hhmm(row.start_at, tz)} end={row.end_at ? hhmm(row.end_at, tz) : undefined}
              stub={{ weekday: caps(formatInTimeZone(at, tz, "EEE")), day: formatInTimeZone(at, tz, "d"), month: caps(formatInTimeZone(at, tz, "MMM")) }}
              place={[row.title ?? "Court", row.club_name].join(" · ")}
              logo={<ClubLogo name={row.club_name} uri={null} size={32} testID="home-next-logo" />}
              pills={<TicketPill label="Confirmed" tone="ok" icon={<Icon name="checkCircle" size={14} color={color.ok} />} />} />
    </Pressable>
  );
}

/** "Club, Town": the club's name as registered, the town translated when the catalogue knows it. */
export function gamePlace(club: string, town: string | null | undefined): string {
  return town ? `${club}${isArabic ? "، " : ", "}${tr(town)}` : club;
}

function GamesStrip() {
  const sportLabel = useSportName();
  const games = useOpenGames(DEFAULT_FILTERS, { signedIn: true });
  // UX 26 Dec: three compact rows (sport, day and time, place, places left) instead of a sideways strip whose second
  // card was cut off; the full list is one tap away
  const rows = (games.data ?? []).slice(0, 3);
  return (
    <View style={styles.section} testID="home-games">
      <View style={styles.sectionHead}>
        <View style={styles.headWithMark}><View style={styles.redMark} /><Text variant="heading" accessibilityRole="header">Games that need players</Text></View>
        <Pressable accessibilityRole="link" onPress={() => router.navigate("/games")} hitSlop={{ left: 12, right: 12 }} style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={styles.link}>See all</Text>
        </Pressable>
      </View>
      {games.isPending ? <Text variant="secondary">Loading…</Text>
        : games.isError && !games.data ? <ErrorState error={games.error} onRetry={() => void games.refetch()} />
        : rows.length === 0 ? (
          <View style={styles.gamesEmpty}>
            <Text variant="secondary">No open games right now.</Text>
            <Pressable accessibilityRole="link" onPress={() => router.navigate("/games")} style={{ minHeight: 44, justifyContent: "center" }} testID="home-post-game">
              <Text style={styles.link}>Post a game</Text>
            </Pressable>
          </View>
        )
        : (
          <View style={styles.gameList}>
            {rows.map((r, i) => {
              const c = boardCard(r, undefined, undefined, sportLabel);
              return (
                <Pressable key={r.match_id} accessibilityRole="button" accessibilityLabel={trList(c.a11yParts, ", ")} testID="home-game"
                           onPress={() => router.push({ pathname: "/game/[id]", params: { id: r.match_id } })}
                           style={({ pressed }) => [styles.gameRow, i > 0 && styles.gameDivider, pressed && { backgroundColor: color.pressed }]}>
                  <View style={styles.gameMark}><SportMark sport={r.sport} size={22} /></View>
                  {/* Paul 26 Dec: the places left share the first line with the time, so the club and town get the full
                      width below (two lines at most) instead of being cut short */}
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={styles.gameTop}>
                      <Text style={[styles.gameWhen, { flexShrink: 1 }]} noTranslate>{trParts([c.when.day, hhmm(r.start_at, BEIRUT)])}</Text>
                      <Text style={styles.spots}>{c.spots.text}</Text>
                    </View>
                    {/* Paul 26 Dec: a known town in Arabic; the club's registered name as written */}
                    <Text variant="secondary" numberOfLines={2} noTranslate>{[tr(sportLabel(r.sport)), gamePlace(r.club_name, r.town)].join(" · ")}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
    </View>
  );
}

export default function Home() {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const session = useSession();
  const insets = useSafeAreaInsets(); // no header on Home: the brand row is the top of the screen
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  // Date rollover (12 Dec): today follows midnight and the return to the foreground; the clubs' next free times are read
  // again when it changes, so "Free times today" never counts the day before.
  const today = useToday(BEIRUT);
  const slots = useHomeDirectory();   // one light row per club (not every club's slots: perf 7 Dec)
  const agenda = useAgenda(!!userId);
  // Shared with the sections below (the same cached queries), so pull-to-refresh renews them too.
  const games = useOpenGames(DEFAULT_FILTERS, { signedIn: !!userId });
  useOnNewDay(today, () => { void slots.refetch(); if (userId) void games.refetch(); });
  const prefs = usePlayingPrefs(userId);

  const [allSports, setAllSports] = useState(false);
  const summary = freeToday(slots.data, today, BEIRUT);
  const sports = summary.sports;
  const clubsToday = summary.clubs;
  const next = agenda.data ? splitAgenda(agenda.data.filter((r) => r.kind === "booking" && r.status === "confirmed")).upcoming[0] : undefined;

  // the spinner shows for a pull only, not for the reads Home makes by itself (lib/pullRefresh.ts)
  const pull = usePullRefresh(() => [slots.refetch(), ...(userId ? [agenda.refetch(), games.refetch(), prefs.refetch()] : [])]);

  return (
    <ScrollView
      testID="home-scroll"
      style={styles.page}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.sm }]}
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
    >
      {/* Bell and Messages in the brand's top-right corner (device test 5 Dec): no row of their own */}
      <HomeBrand actions={userId ? <HomeHeaderIcons /> : undefined} />
      <PendingReservationBanner />

      {/* UX 26 Dec: a short greeting (the date line went: it did not help a decision), then Book a court as the main action
          and Find a game / Find a coach beside each other */}
      <View testID="home-greeting">
        <Text variant="heading" style={styles.greeting} accessibilityRole="header">{greeting(new Date())}</Text>
      </View>

      <View style={styles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr("Find a court")} testID="home-find-court" onPress={() => router.navigate("/courts")}
                   style={({ pressed }) => [styles.primaryAction, pressed && styles.pressedScale]}>
          <View style={styles.primaryIcon}><Icon name="court" size={26} color={color.onDark} /></View>
          <Text style={styles.primaryTitle}>Book a court</Text>
          <Icon name="chevronRight" size={22} color={color.onDark} />
        </Pressable>
        <View style={styles.secondaryRow}>
          <ActionTile testID="home-find-game" icon="players" title="Find a game" label="Find a game" onPress={() => router.navigate("/games")} />
          <ActionTile testID="home-coaches" icon="coach" title="Find a coach" label="Find a coach. Search coaches by sport, level, town and price" onPress={() => router.push("/coaches")} />
        </View>
      </View>

      <View style={styles.freeToday} testID="home-free-today">
        <Text variant="secondary">
          {slots.isSuccess
            ? clubsToday > 0 ? `Free times today at ${summary.capped ? `${clubsToday}+` : clubsToday} ${clubsToday === 1 && !summary.capped ? "club" : "clubs"}` : "Nothing free today. See the coming days."
            : "Free times, today and the coming days"}
        </Text>
        {/* UX 26 Dec: the sports wrap onto more lines, so none is hidden off the edge of the screen */}
        {sports.length > 0 && (
          <View style={styles.sportRow} testID="home-sports">
            {(allSports || sports.length <= SPORTS_FIRST + 1 ? sports : sports.slice(0, SPORTS_FIRST)).map((s) => (
              <Chip key={s} label={sportLabel(s)} tone="sport"
                    icon={<SportMark sport={s} size={16} />}
                    onPress={() => router.navigate({ pathname: "/courts", params: { sport: s } })} />
            ))}
            {/* more than six: the rest one tap away, in place, never off the edge of the screen */}
            {!allSports && sports.length > SPORTS_FIRST + 1 ? (
              <Chip label={`+${sports.length - SPORTS_FIRST} more`} onPress={() => setAllSports(true)} testID="home-sports-more" />
            ) : null}
          </View>
        )}
      </View>

      {userId ? <AreasTile userId={userId} /> : null}

      {/* 15 Dec (WS14): with an upcoming booking, the booking comes first and the areas question after it (it stays, as
          approved, but no longer pushes the next booking below the fold); without one, the question keeps its place */}
      {userId && !next ? <AreasQuestionCard userId={userId} /> : null}

      {userId && !next && agenda.data !== undefined ? (
        // Paul 26 Dec: no upcoming booking is one compact line (mark, words, My bookings), not a section
        <View style={styles.emptyLine} testID="home-no-booking-row">
          <View style={styles.headWithMark}><View style={styles.redMark} /><Text variant="secondary" testID="home-no-booking">No upcoming bookings.</Text></View>
          <Pressable accessibilityRole="link" onPress={() => router.navigate("/bookings")} hitSlop={{ left: 12, right: 12 }} style={{ minHeight: 44, justifyContent: "center" }}>
            <Text style={styles.link}>My bookings</Text>
          </Pressable>
        </View>
      ) : userId ? (
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <View style={styles.headWithMark}><View style={styles.redMark} /><Text variant="heading" accessibilityRole="header">Your next booking</Text></View>
            <Pressable accessibilityRole="link" onPress={() => router.navigate("/bookings")} hitSlop={{ left: 12, right: 12 }} style={{ minHeight: 44, justifyContent: "center" }}>
              <Text style={styles.link}>See all</Text>
            </Pressable>
          </View>
          {next ? (
            <UpNext row={next} />
          ) : agenda.isPending && agenda.fetchStatus === "paused" ? (
            // Offline before the first answer: React Query pauses the read and resumes it on reconnect (as #142).
            <Text variant="secondary" testID="home-agenda-offline">You're offline. Your next booking shows when you're back online.</Text>
          ) : agenda.isPending ? (
            <Text variant="secondary">Loading…</Text>
          ) : (
            // a failed read is not "no bookings": say it failed and offer a retry (player QA, 26 Nov)
            <ErrorState error={agenda.error} onRetry={() => void agenda.refetch()} />
          )}
        </View>
      ) : null}

      {/* Paul 26 Dec: favourite clubs, when there are any, right after the booking (they were last, in a sideways row) */}
      {userId ? <YourClubsRow userId={userId} /> : null}

      {userId && next ? <AreasQuestionCard userId={userId} /> : null}

      {userId ? <GamesStrip /> : null}

      {session.status === "signed-out" ? (
        <View style={styles.empty}>
          <Text variant="secondary">Browse clubs and free times without an account. Sign in when you reserve.</Text>
          <Button label="Sign in" variant="secondary" onPress={() => router.push("/sign-in")} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, gap: space.lg, paddingBottom: 40 },   // Paul 26 Dec: less space between sections
  emptyLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: space.md },
  actions: { gap: space.md },
  pressedScale: { opacity: 0.94, transform: [{ scale: 0.98 }] },   // Paul 26 Dec: a subtle press response on Home's actions
  greeting: { fontSize: 22, lineHeight: 28 },
  primaryAction: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: color.cedar, borderRadius: radius.card, ...elevation.card },
  primaryIcon: { width: 44, height: 44, borderRadius: radius.tile, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" },
  primaryTitle: { flex: 1, fontFamily: font.semibold, fontSize: 18, lineHeight: 24, color: color.onDark },
  secondaryRow: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  areaLine: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  areaText: { flex: 1, fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.ink },
  gameList: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: "hidden", ...elevation.card },
  gameRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64, paddingHorizontal: space.lg, paddingVertical: space.sm },
  gameDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  gameMark: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },
  // Paul 26 Dec: a small red mark before Home's section headings (brand red as a mark only, never text or status)
  headWithMark: { flexDirection: "row", alignItems: "center", gap: space.sm, flexShrink: 1 },
  redMark: { width: 4, height: 18, borderRadius: 2, backgroundColor: color.red },
  gameTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.sm },
  gameWhen: { fontFamily: font.semibold, fontSize: 15, lineHeight: 20, color: color.ink },
  gamesEmpty: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.md },
  action: { flexGrow: 1, flexBasis: 136, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 52, paddingVertical: space.sm, paddingHorizontal: 10, backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, ...elevation.card },
  actionIcon: { width: 30, height: 30, borderRadius: radius.tile, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },
  actionTitle: { flexShrink: 1, fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.ink },
  freeToday: { gap: space.sm },
  bookTitle: { fontFamily: font.semibold, fontSize: 24, lineHeight: 29, color: color.onDark },
  bookSub: { fontFamily: font.regular, fontSize: 15, color: color.onDarkMuted, marginTop: -space.sm },
  sportRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  heroButton: { minHeight: 52, borderRadius: radius.md, backgroundColor: color.card, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  heroButtonText: { fontFamily: font.semibold, fontSize: 16, color: color.cedar },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  tile: { flexGrow: 1, flexBasis: 150, flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: color.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, ...elevation.card },
  tileSub: { fontFamily: font.regular, fontSize: 12, color: color.muted },
  tileTitle: { fontFamily: font.semibold, fontSize: 15, color: color.ink },
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  nextCard: { flexDirection: "row", alignItems: "center", gap: space.lg, padding: space.lg },
  dateBlock: { width: 56, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: color.night, alignItems: "center" },
  dateDay: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 0.6, color: color.onDark },
  dateNum: { fontFamily: font.semibold, fontSize: 22, lineHeight: 26, color: color.onDark },
  dateMon: { fontFamily: font.medium, fontSize: 12, color: color.onDark },
  nextTime: { fontFamily: font.semibold, fontSize: 17, color: color.ink },
  pill: { borderRadius: 999, backgroundColor: color.cedarSoft, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { fontFamily: font.semibold, fontSize: 12, color: color.cedar },
  gameMini: { width: 230, padding: space.lg, gap: 4 },
  overline: { fontFamily: font.semibold, fontSize: 12, letterSpacing: 0.9, color: color.cedar },
  gameTime: { fontFamily: font.semibold, fontSize: 24, lineHeight: 29, color: color.ink },
  spots: { fontFamily: font.semibold, fontSize: 14, color: color.cedarDeep, flexShrink: 0 },
  section: { gap: space.md },
  // Wraps at large text sizes so the link drops below the heading instead of off the screen.
  sectionHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 12 },
  link: { fontFamily: font.semibold, fontSize: 15, color: color.cedar },
  empty: { gap: space.md },
});

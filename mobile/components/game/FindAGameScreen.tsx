import { tr } from "../../lib/i18n";
import { useOnNewDay, useToday } from "../../lib/days";
import { BEIRUT } from "../../lib/queries";
import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { usePullRefresh } from "../../lib/pullRefresh";
import { router, Stack } from "expo-router";
import { Text } from "../Text";
import { Chip } from "../Chip";
import { Icon } from "../Icon";
import { Segmented } from "../Segmented";
import { SportMark } from "../SportMark";
import { useCourtSports } from "../../lib/sports";
import { Empty, ErrorState, Loading } from "../StateView";
import { ScreenTitle } from "../ScreenTitle";
import { Emblem } from "../Brand";
import { GameCard } from "./GameCard";
import { AreaSheet, areaLabel } from "./AreaSheet";
import { useSession } from "../../lib/session";
import { useAreas, useMyLevels } from "../../lib/games";
import { useFindGames } from "../../lib/gameScreens";
import { activeFilterCount, capNote, DEFAULT_FILTERS, myLevelNote, type GameFilters, type When } from "../../lib/gameFilters";
import { useOnline } from "../../lib/online";
import { GAME_WRITES_AVAILABLE } from "../../lib/gameActions";
import { GameBanner } from "./GameBanner";
import { SUSPENDED_TEXT, SUSPENDED_TITLE, useSafety } from "../../lib/safety";
import { color, elevation, font, radius, space, TOUCH } from "../../lib/theme";

const WHEN: { key: When; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "any", label: "Any time" },
];

/** "18:42" in the phone's clock, for "Updated 18:42". */
function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Find a game (approved Stitch export 14; docs/m3/04-ux-spec.md §4.3, journey J1). Every game shown
 * is a row from open_matches() under the player's own session: the filters only choose which games
 * to ask the database for. Posting a game is not offered until game writes are switched on.
 */
export default function FindAGame() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const online = useOnline();
  const [filters, setFilters] = useState<GameFilters>(DEFAULT_FILTERS);
  const boardSports = useCourtSports();   // A13: only activities played on courts   // active sports, alphabetical (admin-managed catalogue)
  const [areaOpen, setAreaOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const board = useFindGames(filters, { signedIn });
  // Date rollover (12 Dec): "Today" means the Beirut day; at midnight (or on return to the foreground) the board is read
  // again and its day labels are redrawn, so yesterday's "Today" is never left on screen.
  const today = useToday(BEIRUT);
  useOnNewDay(today, () => { void board.refetch(); });
  const pull = usePullRefresh(() => board.refetch());   // spinner for a pull only (lib/pullRefresh.ts)
  const levels = useMyLevels({ signedIn });
  const areas = useAreas({ signedIn });
  const suspended = useSafety(signedIn).suspended;
  const set = (patch: Partial<GameFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const active = activeFilterCount(filters);
  const myLevel = filters.sport && levels.data?.[filters.sport] != null ? levels.data[filters.sport] : null;
  const levelNote = myLevelNote(filters, levels.data ?? {});
  const cap = capNote(board.rows.length);
  const sportName = filters.sport ? (boardSports.find((b) => b.code === filters.sport)?.name ?? filters.sport) : "All sports";
  const summary = [tr(sportName), tr(areaLabel(areas.data, filters.governorate, filters.district)), filters.myLevel ? tr(myLevel != null ? `My level (${myLevel})` : "My level") : null].filter(Boolean).join(" · ");

  const header = useMemo(() => (
    <View style={styles.header}>
      <View style={styles.pad}><ScreenTitle title="Games" action={GAME_WRITES_AVAILABLE ? <PostAction onPress={openPost} /> : undefined} /></View>
      {suspended ? <View style={styles.pad}><GameBanner tone="warn" title={SUSPENDED_TITLE} text={SUSPENDED_TEXT} testID="account-suspended" /></View> : null}
      {/* Paul 26 Dec: like Courts, one compact Filters button names what is chosen (sport, area, my level) and opens the
          choices; When stays on screen (the main choice); Clear when anything differs from the start */}
      <View style={[styles.pad, styles.barRow]}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: filtersOpen }}
          accessibilityLabel={`${tr("Filters")}: ${summary}. ${tr(filtersOpen ? "Double tap to hide them" : "Double tap to change them")}`}
          onPress={() => setFiltersOpen((v) => !v)} style={[styles.filterBtn, filtersOpen && styles.filterBtnOpen]} testID="games-filters-toggle">
          <Icon name="filter" size={18} color={color.cedar} />
          <Text noTranslate numberOfLines={2} style={{ flex: 1 }} testID="games-filter-summary">{summary}</Text>
          <Text style={styles.clearText}>{filtersOpen ? "Done" : "Filters"}</Text>
        </Pressable>
        {active > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Clear filters")} onPress={() => setFilters(DEFAULT_FILTERS)} style={styles.clear} testID="games-filters-clear">
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      {filtersOpen ? (
        <View style={{ gap: space.sm }} testID="games-filters-panel">
          <Text variant="eyebrow" style={styles.pad}>Sport</Text>
          <View style={styles.sports} accessibilityLabel={tr("Sport")} testID="games-sports">
            <Chip label="All sports" tone="sport" selected={!filters.sport} onPress={() => set({ sport: null })} />
            {boardSports.map(({ code: s, name }) => (
              <Chip key={s} label={name} tone="sport" selected={filters.sport === s} icon={<SportMark sport={s} size={16} />}
                    onPress={() => set({ sport: filters.sport === s ? null : s })} />
            ))}
          </View>
          <Text variant="eyebrow" style={styles.pad}>Where and level</Text>
          <View style={[styles.pad, styles.filterChips]}>
            <Chip label={areaLabel(areas.data, filters.governorate, filters.district)} onPress={() => setAreaOpen(true)}
                  icon={<Icon name="pin" size={16} color={color.muted} />} />
            <Chip label={myLevel != null ? `My level (${myLevel})` : "My level"} selected={filters.myLevel}
                  icon={<Icon name="check" size={16} color={filters.myLevel ? color.emInk : color.muted} />}
                  onPress={() => set({ myLevel: !filters.myLevel })} />
          </View>
        </View>
      ) : null}
      <View style={styles.pad}>
        <Segmented options={WHEN} value={filters.when} onChange={(when) => set({ when })} />
      </View>
      {levelNote ? <Text variant="caption" style={styles.pad}>{levelNote}</Text> : null}
      {board.load.kind === "ready" ? (
        <View style={[styles.pad, styles.meta]} accessibilityLiveRegion="polite">
          <View style={styles.metaLeft}>
            <View style={[styles.dot, { backgroundColor: board.load.stale ? color.muted : color.cedar }]} />
            <Text variant="caption">{!online ? `Offline · games as of ${clock(board.updatedAt)}` : board.load.stale ? `Couldn't refresh · games as of ${clock(board.updatedAt)}` : `Updated ${clock(board.updatedAt)}`}</Text>
          </View>
          <Text variant="caption">{board.rows.length === 1 ? "1 open game" : `${board.rows.length} open games`}</Text>
        </View>
      ) : null}
    </View>
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [filters, areas.data, levels.data, board.load, board.rows.length, board.updatedAt, online, active, myLevel, levelNote, suspended, filtersOpen, boardSports, summary]);

  if (session.status === "signed-out") {
    return (
      <View style={styles.page}>
        <Stack.Screen options={{ title: "", headerRight: undefined }} />
        <ScrollView contentContainerStyle={styles.guest}>
          <ScreenTitle title="Games" />
          {/* Signed out (approved 4 Dec): what games offer, without promising more than they do; games stay signed-in only. */}
          <View style={styles.guestHero} testID="games-guest">
            <Emblem width={128} dark />
            <Text style={styles.guestTitle} accessibilityRole="header">Find players at your level</Text>
            <Text style={styles.guestBody}>Sign in to see games that need players near you, with the time, club and level of each one.</Text>
            {["Join open games, or ask the organizer", "Chat with the group", "Post your own game"].map((t) => (
              <View key={t} style={styles.guestPoint}><Icon name="check" size={18} color={color.cedar} /><Text style={styles.guestPointText}>{t}</Text></View>
            ))}
            <Pressable accessibilityRole="button" onPress={() => router.push("/sign-in")} testID="games-sign-in"
                       style={({ pressed }) => [styles.guestButton, pressed && { opacity: 0.9 }]}>
              <Text style={styles.guestButtonText}>Sign in to see games</Text>
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Browse courts without an account")} onPress={() => router.navigate("/courts")}
                     style={({ pressed }) => [styles.browse, pressed && { opacity: 0.9 }]} testID="games-browse-courts">
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="strong">Browse courts without an account</Text>
              <Text variant="secondary">See clubs and free times now. Sign in only when you reserve.</Text>
            </View>
            <Icon name="chevronRight" size={20} color={color.muted} />
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  const body = (() => {
    switch (board.load.kind) {
      case "loading": return <Loading label="Loading games" />;
      case "offline-empty": return <Empty title="You're offline" body="Connect to the internet to see games." />;
      case "error": return <ErrorState error={board.load.failure} onRetry={() => void board.refetch()} />;
      case "ready":
        return active > 0
          ? <Empty title="No games match these filters" body="Try another day, area or sport." action="Clear filters" onAction={() => setFilters(DEFAULT_FILTERS)} />
          : <Empty title="No open games right now" body="New games appear here as players post them." {...(GAME_WRITES_AVAILABLE ? { action: "Post a game", onAction: openPost } : {})} />;
      default: return null;
    }
  })();

  return (
    <View style={styles.page}>
      <Stack.Screen options={{ title: "", headerRight: undefined }} />
      <FlatList
        data={board.rows}
        keyExtractor={(r) => r.match_id}
        ListHeaderComponent={header}
        ListEmptyComponent={body ?? undefined}
        ListFooterComponent={cap ? <Text variant="caption" style={styles.cap}>{cap}</Text> : undefined}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        renderItem={({ item }) => (
          <View style={styles.pad}>
            <GameCard row={item} onPress={() => router.push({ pathname: "/game/[id]", params: { id: item.match_id } })} />
          </View>
        )}
        refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
      />
      <AreaSheet
        visible={areaOpen} areas={areas.data} governorate={filters.governorate} district={filters.district}
        onClose={() => setAreaOpen(false)}
        onChoose={(governorate, district) => { set({ governorate, district }); setAreaOpen(false); }}
      />
    </View>
  );
}

const openPost = () => router.push("/games/post");

/** "Post a game" in the header (04-ux-spec.md §4.3 header: green text action). */
function PostAction({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr("Post a game")} onPress={onPress} hitSlop={8}
               style={({ pressed }) => [styles.postAction, pressed && { opacity: 0.6 }]} testID="post-a-game">
      <Icon name="plus" size={18} color={color.onDark} strokeWidth={2.4} />
      <Text style={styles.postActionText} maxFontSizeMultiplier={1.3}>Post a game</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  postAction: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: TOUCH, paddingHorizontal: space.lg, borderRadius: 999, backgroundColor: color.cedar },
  postActionText: { fontFamily: font.semibold, fontSize: 15, color: color.onDark },
  guest: { padding: space.xl, paddingTop: 0, gap: space.lg },
  // Direction A+ (13 Dec): a white card (was night green)
  guestHero: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md, alignItems: "flex-start", ...elevation.card },
  guestTitle: { fontFamily: font.semibold, fontSize: 22, lineHeight: 28, color: color.ink },
  guestBody: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: color.muted },
  guestPoint: { flexDirection: "row", alignItems: "center", gap: space.sm },
  guestPointText: { fontFamily: font.regular, fontSize: 15, color: color.ink, flexShrink: 1 },
  guestButton: { alignSelf: "stretch", minHeight: 52, borderRadius: radius.button, backgroundColor: color.cedar, alignItems: "center", justifyContent: "center", marginTop: space.sm },
  guestButtonText: { fontFamily: font.medium, fontSize: 16, color: color.onDark },
  browse: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  page: { flex: 1, backgroundColor: color.ground },
  list: { paddingBottom: 48 },
  header: { gap: space.md, paddingTop: space.sm, paddingBottom: space.md },
  title: { paddingHorizontal: space.xl, textTransform: "uppercase" },
  pad: { paddingHorizontal: space.xl },
  sports: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingHorizontal: space.xl, paddingVertical: 2 },
  filterRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.sm, rowGap: space.sm },
  filterChips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, flexShrink: 1 },
  barRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  filterBtn: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: TOUCH, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, borderWidth: 1, borderColor: color.line2, backgroundColor: color.card },
  filterBtnOpen: { borderColor: color.cedar },
  clearRow: { flexDirection: "row", alignItems: "center", gap: space.xs },
  clear: { minHeight: TOUCH, minWidth: TOUCH, justifyContent: "center", alignItems: "center", paddingHorizontal: space.sm },
  clearText: { fontFamily: font.semibold, fontSize: 15, color: color.cedar },
  meta: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: space.sm },
  metaLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  cap: { paddingHorizontal: space.xl, paddingTop: space.lg, textAlign: "center" },
});

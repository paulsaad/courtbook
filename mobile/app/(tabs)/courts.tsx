import { isArabic, tr } from "../../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { TextInput } from "../../components/TextInput";
import { usePullRefresh } from "../../lib/pullRefresh";
import { PendingReservationBanner } from "../../components/PendingReservation";
import { router, useLocalSearchParams } from "expo-router";
import { hhmm } from "@shared/time";
import { Text } from "../../components/Text";
import { Chip } from "../../components/Chip";
import { Icon } from "../../components/Icon";
import { DateStrip } from "../../components/DateStrip";
import { ScreenTitle } from "../../components/ScreenTitle";
import { SportMark } from "../../components/SportMark";
import { useCourtSports } from "../../lib/sports";
import { useSportName } from "../../lib/sportNames";
import { useClubCovers, useClubLogos } from "../../lib/clubInfo";
import { ClubThumb } from "../../components/ClubLogo";
import { Freshness } from "../../components/Freshness";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { type ClubDay } from "../../lib/courts";
import { BEIRUT } from "../../lib/queries";
import { useCourtsList } from "../../lib/courtsList";
import { bookingDays, dateLeftWindow, useToday } from "../../lib/days";
import { FavouriteHeart } from "../../components/FavouriteHeart";
import { useSession } from "../../lib/session";
import { usePlayingPrefs, useRememberArea } from "../../lib/playing";
import { areaKey, distanceLabel, sameArea, sortByDistance, type PlayingArea } from "@shared/places";
import { locationNote } from "../../lib/nearby";
import { secureKeyValue, useNearby } from "../../lib/deviceLocation";
import { Segmented } from "../../components/Segmented";
import { ClubMap } from "../../components/ClubMap";
import { MapBelow, MapNotes } from "../../components/ClubMapParts";
import { MapErrorBoundary } from "../../components/MapErrorBoundary";
import { freshnessWords, inLebanon, loadView, placeClubs, saveView, type CourtsView } from "../../lib/clubMap";
import { failureWords, type MapFailure } from "../../lib/mapHealth";
import { mapAvailability } from "../../lib/mapAvailability";
import { useOnline } from "../../lib/online";
import { useAreaList, useClubPoints } from "../../lib/clubDirectory";
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH, elevation } from "../../lib/theme";

/**
 * Courts: which clubs have free times on a day, compared without opening each one (approved
 * design 2). Reads club_day_summary (0129), one row per club, or club_day_slots on older servers; visitors can browse.
 * Signed in (0088): the player's saved areas are one-tap chips, and the area they browsed last — on any device — is
 * where the tab opens. Hearts save favourite clubs (0087).
 */
export default function Courts() {
  // Date rollover (device test 12 Dec: "Today 11" shown on the 12th until the app was closed): today is read again at
  // midnight while the screen is open and whenever the app returns to the foreground (useToday), the strip follows it,
  // and a selected day that has passed moves to today. A later day the player chose stays.
  const today = useToday(BEIRUT);
  const days = useMemo(() => bookingDays(BEIRUT), [today]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [date, setDate] = useState(days[0].key);
  useEffect(() => { if (dateLeftWindow(date, days, true)) setDate(days[0].key); }, [days, date]);
  const [sport, setSport] = useState<string | null>(null);
  const catalogue = useCourtSports();   // A13: only activities played on courts   // active sports, alphabetical (admin-managed catalogue)
  // Home's sport chips open this tab with ?sport=…; a later chip tap on Home changes it again
  const p = useLocalSearchParams<{ sport?: string }>();
  useEffect(() => {
    if (p.sport && /^[a-z][a-z0-9_]{1,30}$/.test(p.sport)) setSport(p.sport);
  }, [p.sport]);
  const session = useSession();
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const playing = usePlayingPrefs(userId);
  const [area, setArea] = useState<PlayingArea | null>(null);
  const [restored, setRestored] = useState(false);
  // open where the player last browsed (their account's last area), once
  useEffect(() => {
    if (restored || !playing.isSuccess) return;
    setRestored(true);
    if (playing.data?.last) setArea(playing.data.last);
  }, [playing.isSuccess, playing.data, restored]);
  const near = useNearby();
  const nearOn = near.state.status === "on";
  // M14 review B: Near me shows every club in Lebanon, nearest first. The area the player was browsing (or the one
  // restored from their account, even if it arrives after Near me came on) never narrows it; it is kept, and comes
  // back when Near me is turned off. Choosing an area chip turns Near me off, including one still asking.
  const browseArea = nearOn ? null : area;
  const remember = useRememberArea(userId);
  const pickArea = (a: PlayingArea | null) => { near.turnOff(); setArea(a); if (userId && playing.data) remember(a); };
  // The area narrowing this list, by name, so an empty result says where it looked (a club with no town, or in
  // another area, is not in it) and offers all of Lebanon in one tap instead of a bare "No free courts".
  const areaShown = browseArea ? (browseArea.label ?? "this area") : null;
  // WS1: List or Map, the same clubs and filters. The choice is remembered on this phone (never a position).
  const maps = useMemo(() => mapAvailability(), []);
  const [view, setView] = useState<CourtsView>("list");
  useEffect(() => { let on = true; void loadView(secureKeyValue).then((v) => { if (on && maps.ok) setView(v); }); return () => { on = false; }; }, [maps.ok]);
  const pickView = (v: CourtsView) => { setView(v); void saveView(secureKeyValue, v); };
  const [mapFailed, setMapFailed] = useState<MapFailure | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Item 3 (12 Dec): offline, the map provider cannot load tiles (and Apple Maps would not say so): the list is shown
  // with a note instead, and the map comes back by itself when the phone is online again.
  const online = useOnline();
  const mapOffline = maps.ok && view === "map" && !online;
  const showMap = maps.ok && view === "map" && !mapFailed && online;
  // 13 Dec: a failure while the connection dropped is retried by itself once the phone is back online (the map is
  // mounted afresh, so its load check starts again). A failure while online waits for "Try the map again".
  const wasOnline = useRef(online);
  useEffect(() => { if (online && !wasOnline.current) setMapFailed(null); wasOnline.current = online; }, [online]);
  const points = useClubPoints(nearOn || showMap);
  // Visitors (no account, nothing saved): the governorates as one-tap chips, so refusing location still leaves a
  // way to narrow the list (spec addendum R2). Not remembered anywhere.
  const govs = useAreaList(!userId);
  const saved = playing.data?.areas ?? [];
  // "Club or town" (the website's Courts search): typed, then searched on the keyboard's Search key
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const q = useCourtsList(date, sport, browseArea, search);
  const pull = usePullRefresh(() => q.refetch());   // spinner for a pull only (lib/pullRefresh.ts)
  const clubs = q.data?.clubs ?? [];
  const free = clubs.filter((c) => c.starts.length > 0);
  // Near me: nearest first by straight-line distance; clubs without a map point keep their order after the others
  // "Nearest first" is only said when the list really is sorted: the club points may still be loading or have failed
  const sorted = nearOn && near.state.status === "on" && !!points.data;
  const open = sorted && near.state.status === "on" && points.data
    ? sortByDistance(free, points.data, near.state.point).map(({ item, km }) => ({ ...item, km }))
    : free.map((c) => ({ ...c, km: null as number | null }));
  const note = locationNote(near.state);
  // At 500 clubs the list is long: cards are drawn 50 at a time (the order still covers every club); a new day, sport,
  // area, search or Near me starts again at the top 50.
  const [limit, setLimit] = useState(CARD_PAGE);
  const listKey = [date, sport, browseArea ? areaKey(browseArea) : "", search, nearOn].join("|");
  useEffect(() => { setLimit(CARD_PAGE); }, [listKey]);
  const visible = open.slice(0, limit);
  const left = open.length - visible.length;
  const covers = useClubCovers(showMap ? [] : visible.map((c) => c.id));
  const logos = useClubLogos(showMap ? [] : visible.map((c) => c.id));   // WS3: one read for the list   // the map fetches only the selected club's
  const origin = near.state.status === "on" ? near.state.point : null;
  // the map shows every club the list query returned for these choices: with free times (emerald) and without (grey)
  const mapped = useMemo(() => placeClubs(clubs, points.data, origin), [clubs, points.data, origin]);
  // the map takes what the filters leave of the screen above the tab bar, and at least MAP_MIN_H (a short phone scrolls)
  const [viewH, setViewH] = useState(0), [areaY, setAreaY] = useState(0), [mapTouch, setMapTouch] = useState(false);
  const mapH = Math.max(MAP_MIN_H, viewH && areaY ? viewH - areaY : 0);
  // the preview card opens under the map: on a short phone the page scrolls so the whole card is in view
  const page = useRef<ScrollViewInstance | null>(null), scrollY = useRef(0);
  const reveal = (bottom: number) => {
    const target = areaY + bottom - viewH;
    if (viewH && areaY && target > scrollY.current + 1) page.current?.scrollTo({ y: target, animated: true });
  };

  // the filter controls are the same element in List mode and in Map mode's open filter panel (nothing is lost)
  // UX 26 Dec: the panel's choices wrap onto lines (no sideways rows hiding sports or areas); the list keeps the day strip
  // under the bar, the map keeps it in the panel (room for the map)
  const filterControls = (
    <>
        <Text variant="eyebrow" style={styles.panelLabel}>Sport</Text>
        <View style={styles.wrapChips} testID="sport-chips">
          <Chip tone="sport" label="All sports" selected={sport === null} onPress={() => setSport(null)} />
          {catalogue.map(({ code: s, name }) => (
            <Chip key={s} tone="sport" label={name} selected={sport === s} onPress={() => setSport(s)} icon={<SportMark sport={s} size={20} />} />
          ))}
        </View>
        <Text variant="eyebrow" style={styles.panelLabel}>Where</Text>
        {userId && playing.data && (
          <View style={styles.wrapChips} testID="area-chips">
            <Chip label="All Lebanon" selected={!nearOn && area === null} onPress={() => pickArea(null)} />
            {saved.map((a) => <Chip key={areaKey(a)} label={a.label ?? a.governorate} selected={!nearOn && sameArea(a, area)} onPress={() => pickArea(a)} />)}
            {area && !saved.some((a) => sameArea(a, area)) && <Chip label={area.label ?? "Last area"} selected={!nearOn} onPress={() => pickArea(area)} />}
            <Chip label={saved.length ? "Edit areas" : "Add your areas"} onPress={() => router.push("/areas")} icon={<Icon name="pin" size={16} color={color.cedar} />} />
          </View>
        )}
        {!userId && govs.data && govs.data.length > 0 && (
          <View style={styles.wrapChips} testID="visitor-area-chips">
            <Chip label="All Lebanon" selected={!nearOn && area === null} onPress={() => pickArea(null)} />
            {govs.data.map((g) => {
              const a: PlayingArea = { governorate: g.code, district: null, town: null, label: g.name_en };
              return <Chip key={g.code} label={g.name_en} selected={!nearOn && sameArea(a, area)} onPress={() => pickArea(a)} />;
            })}
          </View>
        )}
        {showMap ? <DateStrip days={days} selected={date} onSelect={setDate} more windowNote="Book up to 14 days ahead" /> : null}
    </>
  );
  const dayName = days.find((d) => d.key === date);
  const sportLabel = sport ? (catalogue.find((c) => c.code === sport)?.name ?? sport) : "All sports";
  const placeLabel = nearOn ? "Near me" : area ? (area.label ?? area.governorate) : "All Lebanon";
  // M4 (26 Dec): each part translated on its own (the joined line matched no catalogue sentence, so it stayed English in
  // Arabic: "Today 26 · All sports · All Lebanon"); the search text is what the person typed and is never looked up
  const filterSummary = [...[dayName ? `${dayName.weekday} ${dayName.day}` : date, sportLabel, placeLabel].map((p) => tr(p)), search ? `“${search}”` : null].filter(Boolean).join(" · ");
  // Clear (UX 26 Dec): back to the screen's own start (first day, all sports, all of Lebanon, no search, Near me off)
  const changed = date !== days[0].key || sport !== null || area !== null || nearOn || !!search;
  const resetFilters = () => { setDate(days[0].key); setSport(null); if (area !== null) pickArea(null); else near.turnOff(); setTyped(""); setSearch(""); };

  return (
    <ScrollView
      ref={page}
      onScroll={(e) => { scrollY.current = e.nativeEvent.contentOffset.y; }}
      scrollEventThrottle={32}
      style={styles.page}
      // Map mode: the page still scrolls (a short phone needs it to reach the map), except while a finger is on the
      // map, which then gets every gesture (pan, zoom) instead of the page
      scrollEnabled={!mapTouch}
      onLayout={(e) => setViewH(Math.round(e.nativeEvent.layout.height))}
      contentContainerStyle={{ paddingBottom: showMap ? 0 : 32 }}
      // with the search keyboard open, the first tap on a club opens it (not just closes the keyboard)
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
    >
      <View style={{ paddingHorizontal: 20 }}><ScreenTitle title="Courts" /></View>
      <PendingReservationBanner style={{ marginHorizontal: 16, marginTop: 12 }} />
      {/* UX 26 Dec: one compact bar in both views. Row 1: List/Map and Near me. Row 2: what is chosen (day, sport, place,
          search) on a button that opens the filters, and Clear when anything differs from the start. The list keeps the
          day strip under the bar (dates are the main choice); the map keeps it in the panel. Same filters as before. */}
      <View style={styles.filters} testID="map-filter-bar">
        <View style={styles.compactRow}>
          {maps.ok ? (
            <View style={{ flex: 1 }} testID="courts-view">
              <Segmented options={[{ key: "list", label: "List" }, { key: "map", label: "Map" }]} value={view} onChange={(v) => { setMapFailed(null); setFiltersOpen(false); pickView(v); }} />
            </View>
          ) : <View style={{ flex: 1 }} />}
          <Chip label={near.busy ? "Finding you…" : "Near me"} selected={nearOn} disabled={near.busy} testID="near-me"
            onPress={() => void near.toggle()} icon={<Icon name="compass" size={16} color={nearOn ? color.emInk : color.cedar} />} />
        </View>
        {/* Paul 26 Dec: the club or town search is on screen at once, beside a compact Filters button (no taller bar) */}
        <View style={styles.compactRow}>
          <View style={{ flex: 1 }}>
          <View style={[styles.search, { marginHorizontal: 0 }]} testID="courts-search">
            <Icon name="search" size={18} color={color.muted} />
            <TextInput
              value={typed} onChangeText={setTyped} onSubmitEditing={() => setSearch(typed.trim())} returnKeyType="search" enterKeyHint="search"
              placeholder={tr("Club or town")} placeholderTextColor={color.booked} accessibilityLabel={tr("Search clubs or towns")} autoCorrect={false}
              maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.searchInput} testID="courts-search-input"
            />
            {typed ? (
              <Pressable accessibilityRole="button" accessibilityLabel={tr("Clear search")} onPress={() => { setTyped(""); setSearch(""); }} style={styles.clear} testID="courts-search-clear">
                <Icon name="close" size={18} color={color.muted} />
              </Pressable>
            ) : null}
          </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: filtersOpen }}
            accessibilityLabel={`${tr("Filters")}: ${filterSummary}. ${tr(filtersOpen ? "Double tap to hide them" : "Double tap to change them")}`}
            onPress={() => { if (filtersOpen) setSearch(typed.trim()); setFiltersOpen((v) => !v); }} style={[styles.filterBtn, filtersOpen && styles.compactBtnOpen]} testID="map-filters-toggle">
            <Icon name="filter" size={18} color={color.cedar} />
            <Text style={{ color: color.cedar, fontWeight: "600" }}>{filtersOpen ? "Done" : "Filters"}</Text>
          </Pressable>
        </View>
        {/* what is chosen, in one line, with Clear when it differs from the start */}
        <View style={styles.summaryRow}>
          <Text noTranslate numberOfLines={1} variant="caption" style={{ flex: 1 }} testID="map-filter-summary">{filterSummary}</Text>
          {changed ? (
            <Pressable accessibilityRole="button" onPress={resetFilters} style={styles.reset} testID="courts-filters-reset" hitSlop={8}>
              <Text style={{ color: color.cedar, fontWeight: "600" }}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        {note ? <Text variant="secondary" style={{ paddingHorizontal: space.lg }} testID="near-note">{note}</Text> : null}
        {search ? <Text variant="secondary" style={{ paddingHorizontal: 20 }} testID="courts-search-note">Showing clubs matching “{search}”</Text> : null}
        {filtersOpen ? (
          <View testID="map-filters-panel" style={{ gap: space.sm }}>
            {filterControls}
            <View style={{ paddingHorizontal: 20 }}>
              <Pressable accessibilityRole="button" onPress={() => { setSearch(typed.trim()); setFiltersOpen(false); }} style={styles.done} testID="map-filters-done">
                <Text style={{ color: color.onDark, fontWeight: "600" }}>{showMap ? "Show the map" : "Show results"}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {!showMap ? <DateStrip days={days} selected={date} onSelect={setDate} more windowNote="Book up to 14 days ahead" /> : null}
      </View>
      {showMap ? (
        // 16 Dec (Paul, WS1): the map itself is never withheld. It opens on Lebanon whatever the clubs, their points or
        // the player's position; club loading, errors and clubs without a map point are said around it, not instead of it.
        <>
          <MapNotes placed={mapped.placed.length} unplaced={mapped.unplaced.length}
            outside={near.state.status === "on" && !inLebanon(near.state.point)}
            loading={q.isPending || (!points.data && !points.isError)}
            failed={q.isError && !q.data} pointsFailed={points.isError && !points.data} />
          {q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
          {points.isError && !points.data ? (
            <View style={[styles.pointsError, { paddingHorizontal: 20 }]} testID="map-points-error">
              <Text variant="secondary" accessibilityRole="alert" style={{ flexShrink: 1 }}>Couldn't load club locations, so no club is marked on the map. Every club is in the list.</Text>
              <Pressable accessibilityRole="button" onPress={() => void points.refetch()} style={styles.more} testID="map-points-retry"><Text style={styles.moreText}>Try again</Text></Pressable>
            </View>
          ) : null}
          <View style={{ minHeight: mapH }} onLayout={(e) => setAreaY(Math.round(e.nativeEvent.layout.y))} testID="map-area">
            {mapH > 0 ? (
              <MapErrorBoundary key={[date, sport, search, browseArea ? areaKey(browseArea) : ""].join("|")} onError={() => setMapFailed("style")}><ClubMap key={[date, sport, search, browseArea ? areaKey(browseArea) : ""].join("|")} clubs={mapped.placed} origin={origin && inLebanon(origin) ? origin : null}
                date={date} sport={sport} availability={maps as Extract<typeof maps, { ok: true }>} height={mapH}
                onLoadError={setMapFailed} onReveal={reveal} onMapTouch={setMapTouch} /></MapErrorBoundary>
            ) : null}
          </View>
          {q.data ? (
            <MapBelow placed={mapped.placed.length} unplaced={mapped.unplaced} pointsFailed={points.isError && !points.data} date={date} sport={sport} timeOf={(c) => hhmm(c.starts[0], c.timezone)}
              freshness={freshnessWords(q.dataUpdatedAt || null, (ms) => hhmm(new Date(ms).toISOString(), BEIRUT))} />
          ) : null}
        </>
      ) : (<>
      {mapOffline ? <Text variant="secondary" accessibilityRole="alert" style={{ paddingHorizontal: 20, paddingTop: space.md }} testID="map-offline">You're offline, so the map can't load. It comes back when you're connected. Here is the list.</Text>
        : mapFailed && view === "map" ? (
          <View style={[styles.pointsError, { paddingHorizontal: 20, paddingTop: space.md }]} testID="map-failed">
            <Text variant="secondary" accessibilityRole="alert" style={{ flexShrink: 1 }}>{failureWords(mapFailed)}</Text>
            <Pressable accessibilityRole="button" onPress={() => setMapFailed(null)} style={styles.more} testID="map-retry"><Text style={styles.moreText}>Try the map again</Text></Pressable>
          </View>
        ) : null}

      <View style={styles.summary}>
        {q.isSuccess && sorted && <Text variant="secondary">Nearest first · straight-line distances</Text>}
        {nearOn && points.isError && !points.data && (
          <View style={styles.pointsError} testID="points-error">
            <Text variant="secondary" accessibilityRole="alert" style={{ flexShrink: 1 }}>Couldn't load club locations, so the list isn't sorted by distance.</Text>
            <Pressable accessibilityRole="button" onPress={() => void points.refetch()} style={styles.more}><Text style={styles.moreText}>Try again</Text></Pressable>
          </View>
        )}
        {q.isSuccess && (
          <Text variant="label">
            {open.length === 0 ? (areaShown ? `No free courts in ${areaShown}` : "No free courts") : `${open.length} ${open.length === 1 ? "club" : "clubs"} with free times`}
          </Text>
        )}
        {q.isSuccess && maps.ok && clubs.length > free.length && (
          <Text variant="secondary" testID="courts-none-free">{`${clubs.length - free.length} more ${clubs.length - free.length === 1 ? "club has" : "clubs have"} no free times this day. The map shows them in grey.`}</Text>
        )}
        {q.data?.incomplete && <Text variant="secondary" testID="courts-incomplete">Showing the first 2,000 clubs. Search or choose an area to narrow the list.</Text>}
        <Freshness lastSuccessAt={q.dataUpdatedAt} fetching={q.isFetching} failedSinceSuccess={q.isError && q.dataUpdatedAt > 0} />
      </View>

      {q.isPending && q.fetchStatus === "paused" ? (
        // Offline before the first answer: React Query pauses the read and resumes it on reconnect (as #142).
        <Empty title="You're offline" body="Connect to the internet to see free courts." />
      ) : q.isPending ? (
        <Loading label="Loading courts" />
      ) : q.isError && !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : open.length === 0 ? (
        search ? (
          <Empty title={`No free courts matching “${search}”`} body="Check the spelling, try another day, or clear the search." action="Clear search" onAction={() => { setTyped(""); setSearch(""); }} />
        ) : areaShown ? (
          <Empty title={`Nothing free in ${areaShown} that day`} body="You're seeing one area only. Show every club in Lebanon, or try another day or sport."
                 action="Show all Lebanon" onAction={() => pickArea(null)} />
        ) : (
          <Empty title="Nothing free that day" body="Try another day or another sport." />
        )
      ) : (
        <View style={styles.list}>
          {visible.map((c) => <ClubCard key={c.id} club={c} date={date} sport={sport} cover={covers.data?.get(c.id) ?? null} logo={logos.data?.get(c.id) ?? null} userId={userId} km={c.km} />)}
          {left > 0 && (
            <Pressable accessibilityRole="button" onPress={() => setLimit((n) => n + CARD_PAGE)} style={styles.showMore} testID="courts-show-more">
              <Text style={styles.moreText}>{`Show ${Math.min(CARD_PAGE, left)} more ${Math.min(CARD_PAGE, left) === 1 ? "club" : "clubs"} (${left} left)`}</Text>
            </Pressable>
          )}
        </View>
      )}
      </>)}
    </ScrollView>
  );
}

/**
 * Above this text scale the price moves under the club name instead of beside it: on a 360 dp phone
 * the column beside the price is too narrow and words break mid-word ("Batr/oun", F1, 18 Nov).
 */
export const PRICE_BESIDE_NAME_MAX_SCALE = 1.3;

/** The map area's smallest height (dp): the toolbar above and at least MAP_MIN_VISIBLE of map. The preview card opens
 *  below the map and the page scrolls to it on a short phone. */
export const MAP_MIN_H = 302;   // 13 Dec: + the map-data credits line under the map (22 dp), so the map itself keeps 224 dp

/** Club cards drawn at a time on the Courts list (perf, 7 Dec: 500 clubs). */
export const CARD_PAGE = 50;

/**
 * Also by width (Android test, 5 Dec): beside the price and the heart, a 360–410 dp phone left the name about 100 dp
 * and a club name wrapped over four lines. The price goes under the name whenever, beside it, the name would get less
 * than NAME_MIN_DP (both scaled with the text size). Wide screens keep the price beside the name.
 */
export const PRICE_SLOT_DP = 96;
export const NAME_MIN_DP = 150;
export function priceStacked(columnWidth: number, fontScale: number): boolean {
  if (fontScale > PRICE_BESIDE_NAME_MAX_SCALE) return true;
  if (columnWidth <= 0) return false;            // not measured yet: as before, until the first layout
  return columnWidth - PRICE_SLOT_DP * fontScale < NAME_MIN_DP * fontScale;
}

export function ClubCard({ club, date, sport, cover, logo = null, userId = null, km = null }: { club: ClubDay; date: string; sport: string | null; cover: string | null; logo?: string | null; userId?: string | null; km?: number | null }) {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const dist = km != null ? distanceLabel(km) : null;
  const { fontScale } = useWindowDimensions();
  const [columnWidth, setColumnWidth] = useState(0);
  const stacked = priceStacked(columnWidth, fontScale);
  const go = (at?: string) =>
    router.push({ pathname: "/club/[id]", params: { id: club.id, name: club.name, date, ...(sport ? { sport } : {}), ...(at ? { at } : {}) } });
  const shown = club.starts.slice(0, 3);
  // startCount null: the server said only the first free time (summary without first_starts): "More times", no number
  // club_day_slots' price_from is the cheapest rule across the whole club, every sport. It is only
  // honest as "from" when no sport is chosen; with a sport, the exact prices are on the club screen.
  const from = sport ? null : club.priceFrom;
  // Only courts with at least one free start that day come back, so this counts free courts.
  // whole sentences per case, so each has its own Arabic (a sentence assembled from "court"/"courts" fragments can't be
  // translated: the website and the app refuse a result that still holds English)
  const label = sport ? sportLabel(sport).toLowerCase() : "";
  const courts = club.courtCount === 1
    ? (sport ? `1 ${label} court free` : "1 court free")
    : (sport ? `${club.courtCount} ${label} courts free` : `${club.courtCount} courts free`);
  const more = club.startCount === null ? null : (club.startCount ?? club.starts.length) - shown.length;
  return (
    <View style={styles.card}>
      {/* the heart sits beside the card's button, not inside it: VoiceOver reads a button as one element */}
      <View style={styles.cardTopRow}>
      <Pressable accessibilityRole="button" accessibilityLabel={[club.name, dist?.a11y, club.town, courts, from !== null ? `from ${from} dollars an hour` : null].filter(Boolean).join(", ")} onPress={() => go()} style={[styles.cardTop, { flex: 1 }]}>
        <ClubThumb name={club.name} cover={cover} logo={logo} size={56} />
        <View style={{ flex: 1, minWidth: 0 }} testID="club-name-column" onLayout={(e) => setColumnWidth(Math.round(e.nativeEvent.layout.width))}>
          <View testID="club-name-row" style={stacked ? styles.nameStacked : styles.nameRow}>
            {/* No line limit: at the largest text sizes the full name wraps rather than being cut (F1). */}
            <Text style={styles.name}>{club.name}</Text>
            {from !== null && (
              <Text style={styles.from}>{tr("from {0}").split("{0}")[0]}<Text style={styles.price}>${from}</Text>{isArabic ? " للساعة" : "/h"}</Text>
            )}
          </View>
          <Text variant="secondary">
            {[dist?.text, club.town, courts].filter(Boolean).join(" · ")}
          </Text>
          {club.isDemo && <Text style={styles.demo}>Demo club, not a real venue</Text>}
        </View>
      </Pressable>
      {userId ? <FavouriteHeart clubId={club.id} clubName={club.name} userId={userId} /> : null}
      </View>
      <View style={styles.times}>
        {shown.map((s) => (
          <Pressable key={s} accessibilityRole="button" accessibilityLabel={`${hhmm(s, club.timezone)} at ${club.name}`} onPress={() => go(s)} style={styles.time}>
            <Text style={styles.timeText}>{hhmm(s, club.timezone)}</Text>
          </Pressable>
        ))}
        {(more === null || more > 0) && (
          <Pressable accessibilityRole="button" accessibilityLabel={more === null ? `More times at ${club.name}` : `${more} more times at ${club.name}`} onPress={() => go()} style={styles.more}>
            <Text style={styles.moreText}>{more === null ? "More times" : `+${more} more`}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  compactRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16 },
  compactBtn: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: TOUCH, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, borderWidth: 1, borderColor: color.line2, backgroundColor: color.card },
  compactBtnOpen: { borderColor: color.cedar },
  done: { minHeight: TOUCH, alignItems: "center", justifyContent: "center", borderRadius: radius.md, backgroundColor: color.cedar },
  page: { flex: 1, backgroundColor: color.ground },
  cardTopRow: { flexDirection: "row", alignItems: "flex-start" },
  filters: { backgroundColor: color.card, borderBottomWidth: 1, borderBottomColor: color.line, paddingTop: space.md, paddingBottom: space.md, gap: space.md },
  chips: { gap: 8, paddingHorizontal: 20 },
  wrapChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 20 },
  panelLabel: { paddingHorizontal: 20, marginTop: space.xs },
  reset: { minHeight: 32, justifyContent: "center", paddingHorizontal: space.sm },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 20, minHeight: 24, marginTop: -space.xs },
  filterBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: TOUCH, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: color.line2, backgroundColor: color.card },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 20, paddingStart: 14, borderWidth: 1, borderColor: color.line2, borderRadius: radius.pill, backgroundColor: color.card, minHeight: TOUCH },
  searchInput: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 8 },
  clear: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  summary: { paddingHorizontal: 20, paddingTop: space.lg, gap: 4 },
  list: { padding: 20, paddingTop: space.md, gap: 10 },
  card: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: 12, ...elevation.card },   // Paul 26 Dec: slightly more compact (56 thumb, 12 padding)
  cardTop: { flexDirection: "row", gap: 12 },
  nameRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  nameStacked: { gap: 2 },
  name: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, color: color.ink, flexShrink: 1 },
  from: { fontFamily: font.regular, fontSize: 13, color: color.muted },
  price: { fontFamily: font.score, fontSize: 20, color: color.ink },
  demo: { fontFamily: font.semibold, fontSize: 13, color: color.warnInk, marginTop: 2 },
  times: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10, alignItems: "center" },
  time: { minHeight: 44, minWidth: 64, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1.5, borderColor: color.cedar, alignItems: "center", justifyContent: "center" },
  timeText: { fontFamily: font.score, fontSize: 18, color: color.cedarDeep },
  pointsError: { flexDirection: "row", alignItems: "center", gap: 8 },
  more: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  showMore: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.cedar, backgroundColor: color.card },
  moreText: { fontFamily: font.semibold, fontSize: 15, color: color.cedarDeep },
});

import { tr } from "../../lib/i18n";
import { useMemo, useState, type ReactNode } from "react";
import { initials } from "../../lib/profile";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { usePullRefresh } from "../../lib/pullRefresh";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Text } from "../../components/Text";
import { Icon } from "../../components/Icon";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { useSession } from "../../lib/session";
import { nameOf, useSports } from "../../lib/sports";
import { NO_FILTER, OFFLINE_BODY, coachesAt, filterCoaches, groupCoaches, priceLine, sportsLine, useCoaches, useCoachSearch, type CoachEntry, type CoachFilter } from "../../lib/coaches";
import { Avatar } from "../../components/Avatar";
import { Chip } from "../../components/Chip";
import { Field } from "../../components/desk/form";
import { color, font, radius, space, TOUCH, elevation } from "../../lib/theme";
import { APP_NAME } from "../../lib/brand";

/**
 * Coaches (M4): every coach a club has approved, with sports, club and hourly price, as on the website's /coaches.
 * `?club=<id>` (from a club's Info tab) shows only that club's coaches. A row opens the coach.
 * 18 Dec (WS1, s12): independent coaches too (no club, their own town). One row per coach, with every place they coach;
 * search by name or town; filters for sport, level, independent or at a club, and a price ceiling.
 */
export default function Coaches() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const { club } = useLocalSearchParams<{ club?: string }>();
  // s12: the whole directory from coach_search (one row per coach, photo, starting price); a club's own list stays on
  // coaches_directory. Before s12 (no coach_search) the directory answers as before.
  const search = useCoachSearch({ signedIn, enabled: !club });
  const dir = useCoaches({ signedIn });
  const useSearch = !club && !search.isError;
  const q = useSearch ? search : dir;
  const pull = usePullRefresh(() => q.refetch());
  const sports = useSports();
  const rows = coachesAt(dir.data, club);
  const clubName = club ? rows[0]?.club_name ?? undefined : undefined;
  const [f, setF] = useState<CoachFilter>(NO_FILTER);
  const all = useMemo(() => (useSearch ? search.data ?? [] : groupCoaches(rows)), [useSearch, search.data, rows]);
  const shown = useMemo(() => filterCoaches(all, f), [all, f]);
  const filtered = f !== NO_FILTER && JSON.stringify(f) !== JSON.stringify(NO_FILTER);
  const offered = useMemo(() => [...new Set(all.flatMap((c) => c.sports))], [all]);
  const [open, setOpen] = useState(false);
  const summary = filterSummary(f, (code) => nameOf(code, sports), !club);
  const page = (body: ReactNode) => (
    <View style={styles.page}>
      <Stack.Screen options={{ title: clubName ? `Coaches at ${clubName}` : "Coaches" }} />
      {body}
    </View>
  );

  if (session.status === "signed-out") return page(<SignInPrompt title="Find a coach" body="Coaches and their prices are shown to signed-in players." />);
  // Offline before the first answer: React Query pauses the read (fetchStatus "paused") and resumes it on reconnect;
  // without this the screen would show the spinner indefinitely (#141 review).
  if (q.isPending && q.fetchStatus === "paused") return page(<Empty title="You're offline" body={OFFLINE_BODY} />);
  if (q.isPending) return page(<Loading label="Loading coaches" />);
  if (q.isError && !q.data) return page(<ErrorState error={q.error} onRetry={() => void q.refetch()} />);
  return page(
    <FlatList
      data={shown}
      keyExtractor={(c) => c.coach_id}
      ListHeaderComponent={all.length ? (
        <View style={styles.filters} testID="coach-filters">
          <Field label="Search by name or town" value={f.q} onChangeText={(t) => setF({ ...f, q: t })} autoCorrect={false} returnKeyType="search" testID="coach-search" />
          {/* 26 Dec UX (as Games and Courts): one Filters button names what is chosen and opens the choices, which wrap
              instead of scrolling sideways; Clear when anything is chosen */}
          <View style={styles.barRow}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
              accessibilityLabel={`${tr("Filters")}: ${summary}. ${tr(open ? "Double tap to hide them" : "Double tap to change them")}`}
              onPress={() => setOpen((v) => !v)} style={[styles.filterBtn, open && styles.filterBtnOpen]} testID="coach-filters-toggle">
              <Icon name="filter" size={18} color={color.cedar} />
              <Text noTranslate numberOfLines={2} style={{ flex: 1 }} testID="coach-filter-summary">{summary}</Text>
              <Text style={styles.clear}>{open ? "Done" : "Filters"}</Text>
            </Pressable>
            {filtered ? (
              <Pressable accessibilityRole="button" accessibilityLabel={tr("Clear filters")} onPress={() => setF(NO_FILTER)} hitSlop={8} style={styles.clearBtn} testID="coach-f-clear">
                <Text style={styles.clear}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
          {open ? (
            <View style={styles.panel} testID="coach-filters-panel">
              {offered.length > 1 ? <>
                <Text variant="eyebrow">Sport</Text>
                <View style={styles.chips}>
                  {offered.map((code) => <Chip key={code} label={nameOf(code, sports)} selected={f.sport === code} onPress={() => setF({ ...f, sport: f.sport === code ? null : code })} testID={`coach-f-sport-${code}`} />)}
                </View>
              </> : null}
              <Text variant="eyebrow">Level</Text>
              <View style={styles.chips}>
                {LEVELS.map((l) => <Chip key={l.code} label={l.label} selected={f.level === l.code} onPress={() => setF({ ...f, level: f.level === l.code ? null : l.code })} testID={`coach-f-level-${l.code}`} />)}
              </View>
              <Text variant="eyebrow">Lessons</Text>
              <View style={styles.chips}>
                {club ? null : KINDS.map((k) => <Chip key={k.code} label={k.label} selected={f.kind === k.code} onPress={() => setF({ ...f, kind: f.kind === k.code ? "all" : k.code })} testID={`coach-f-kind-${k.code}`} />)}
                {all.some((c) => c.group_lessons) ? <Chip label="Group lessons" selected={!!f.group} onPress={() => setF({ ...f, group: !f.group })} testID="coach-f-group" /> : null}
              </View>
              <Text variant="eyebrow">Price</Text>
              <View style={styles.chips}>
                {PRICES.map((p) => <Chip key={p} label={`Up to $${p}`} selected={f.maxPrice === p} onPress={() => setF({ ...f, maxPrice: f.maxPrice === p ? null : p })} testID={`coach-f-price-${p}`} />)}
              </View>
            </View>
          ) : null}
          {filtered ? <Text variant="caption" testID="coach-f-count">{shown.length} of {all.length}</Text> : null}
        </View>
      ) : undefined}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      ListEmptyComponent={all.length
        ? <Empty title="No coach matches" body="Try fewer filters." />
        : <Empty title="No coaches listed yet" body={club ? `This club has no coaches listed in ${APP_NAME} yet.` : `Coaches appear here once MatchSlot or a club approves them.`} />}
      renderItem={({ item }) => <CoachListRow c={item} sportsText={sportsLine(item.sports, (s) => nameOf(s, sports))} />}
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
      testID="coaches-list"
    />,
  );
}

/** What the Filters button says: each chosen filter, or "All coaches" (labels translated; joined with " · "). */
export function filterSummary(f: CoachFilter, sportName: (code: string) => string, kinds = true): string {
  const parts = [
    f.sport ? sportName(f.sport) : null,
    f.level ? LEVELS.find((l) => l.code === f.level)?.label ?? null : null,
    kinds && f.kind !== "all" ? KINDS.find((k) => k.code === f.kind)?.label ?? null : null,
    f.group ? "Group lessons" : null,
    f.maxPrice != null ? `Up to $${f.maxPrice}` : null,
  ].filter((x): x is string => !!x).map((x) => tr(x));
  return parts.length ? parts.join(" · ") : tr("All coaches");
}

const LEVELS = [{ code: "beginner", label: "Beginner" }, { code: "intermediate", label: "Intermediate" }, { code: "advanced", label: "Advanced" }];
const KINDS = [{ code: "independent", label: "Independent" }, { code: "club", label: "At a club" }] as const;
const PRICES = [20, 30, 50];

export function CoachListRow({ c, sportsText }: { c: CoachEntry; sportsText: string }) {
  const name = c.name ?? "Coach";
  const place = c.places.length > 2 ? `${c.places.slice(0, 2).join(" · ")} +${c.places.length - 2}` : c.places.join(" · ") || (c.town ?? "");
  const price = c.from_usd != null ? `From $${Number(c.from_usd).toFixed(0)}` : priceLine(c.price_usd);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${sportsText}, ${place}, ${price.replace("/h", " an hour")}`}
               accessibilityHint={tr("Opens the coach")}
               onPress={() => router.push({ pathname: "/coaches/[id]", params: c.club_id ? { id: c.coach_id, club: c.club_id } : { id: c.coach_id } })}
               style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} testID={`coach-${c.coach_id}`}>
      {c.profile_id ? <Avatar id={c.profile_id} name={name} version={c.photo_version} size={44} />
        : <View style={styles.avatar}><Text style={styles.initial}>{initials(name)}</Text></View>}
      <View style={styles.middle}>
        <Text style={styles.name}>{name}</Text>
        {sportsText ? <Text variant="secondary">{sportsText}</Text> : null}
        <Text variant="caption">{place}</Text>
      </View>
      <Text style={styles.price}>{price}</Text>
      <Icon name="chevronRight" size={20} color={color.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  list: { padding: space.lg, paddingBottom: 48, flexGrow: 1 },
  sep: { height: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: color.cedarSoft },
  initial: { fontFamily: font.semibold, fontSize: 17, color: color.cedarDeep },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
  price: { fontFamily: font.semibold, fontSize: 15, color: color.ink, maxWidth: 96, textAlign: "right" },
  filters: { gap: space.sm, paddingBottom: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  clear: { fontFamily: font.semibold, color: color.cedar },
  barRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  filterBtn: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: TOUCH, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, borderWidth: 1, borderColor: color.line2, backgroundColor: color.card },
  filterBtnOpen: { borderColor: color.cedar },
  clearBtn: { minHeight: TOUCH, minWidth: TOUCH, justifyContent: "center", alignItems: "center", paddingHorizontal: space.sm },
  panel: { gap: space.sm, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
});

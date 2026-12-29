import { useMemo, useRef, type ReactNode } from "react";
import { FlatList, Linking, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { usePullRefresh } from "../lib/pullRefresh";
import { router, Stack } from "expo-router";
import { Text } from "../components/Text";
import { Icon } from "../components/Icon";
import { Empty, ErrorState, Loading } from "../components/StateView";
import { SignInPrompt } from "../components/SignInPrompt";
import { useSession } from "../lib/session";
import { noticeGameLine, noticeParts, noticeTarget, noticeText, kindIcon, relativeTime, useActivity, type Notice } from "../lib/activity";
import { useSeenScreen } from "../lib/seenScreen";
import { installedVariant } from "../lib/appIdentity";
import { API_ORIGIN } from "../lib/apiOrigins";
import { rowRegion } from "../lib/seenMap";
import { useAgenda } from "../lib/bookings";
import { color, font, radius, space, TOUCH, elevation } from "../lib/theme";

/**
 * Activity (§4.7): the player's own notices, newest first. A row opens its game. Unread rows are bold
 * with a leading dot (two signals, not colour alone). 0.8.0 read rules: opening the list marks nothing by itself; a
 * notice is read when ITS row has been on screen (half visible, 1 s, in front, same account). Rows below the fold keep
 * their dot until scrolled into view. The rows that were unread stay bold for this visit. Deleting is not in the app yet.
 */
export default function Activity() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const q = useActivity({ signedIn });
  const agenda = useAgenda(signedIn);   // the games the player is in: names each notice's game (never message text)
  const pull = usePullRefresh(() => [q.refetch(), agenda.refetch()]);   // spinner for a pull only (lib/pullRefresh.ts)
  // unread when first seen on this visit: they stay marked as new until the person leaves
  const fresh = useRef(new Set<string>());
  (q.data ?? []).forEach((n) => { if (!n.read_at) fresh.current.add(n.id); });
  const notices = useMemo(() => (q.data ?? []).filter((n) => !n.read_at && typeof n.rev === "number").map((n) => ({ id: n.id, rev: n.rev as number, region: rowRegion(n.id) })), [q.data]);
  // the Activity cache is emptied at every account change (SessionProvider), so its rows are the signed-in account's
  const seen = useSeenScreen({ notices, noticesOwner: session.status === "signed-in" && q.isSuccess ? session.session.user.id : null, readVia: "app-activity", scope: "activity" });
  const tracker = useRef(seen.tracker);
  tracker.current = seen.tracker;
  // the list's own viewability (half of a row visible), reported row by row; a stable callback (FlatList requires it)
  const onViewable = useRef(({ changed }: { changed: { key: string; isViewable: boolean }[] }) => {
    for (const v of changed) if (v.key) tracker.current?.setRegion(rowRegion(v.key), v.isViewable ? 1 : 0);
  }).current;
  const page = (body: ReactNode) => <View style={styles.page}><Stack.Screen options={{ title: "Activity" }} />{body}</View>;

  if (session.status === "signed-out") return page(<SignInPrompt title="Your activity" body="Sign in to see requests, messages and changes to your games." />);
  // Offline before the first answer: React Query pauses the read and resumes it on reconnect (Games, #141).
  if (q.isPending && q.fetchStatus === "paused") return page(<Empty title="You're offline" body="Connect to the internet to see your activity." />);
  if (q.isPending) return page(<Loading label="Loading activity" />);
  if (q.isError && !q.data) return page(<ErrorState error={q.error} onRetry={() => void q.refetch()} />);
  const rows = q.data ?? [];
  return page(
    <FlatList
      data={rows}
      keyExtractor={(n) => n.id}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      ListEmptyComponent={<Empty title="Nothing here yet" body="Join requests, messages and changes to your games show up here." action="Find a game" onAction={() => router.navigate("/games")} />}
      renderItem={({ item }) => <ActivityRow n={item} unread={fresh.current.has(item.id)} game={noticeGameLine(item, agenda.data)} />}
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
      onViewableItemsChanged={onViewable}
      testID="activity-list"
      viewabilityConfig={VIEWABILITY}
    />,
  );
}

const VIEWABILITY = { itemVisiblePercentThreshold: 50 };
/** This app's own website (fixed per installed app, lib/apiOrigins): where an administrator reviews a new application. */
const WEBSITE: string | null = installedVariant ? API_ORIGIN[installedVariant] : null;

export function ActivityRow({ n, now, unread = !n.read_at, game = null }: { n: Notice; now?: Date; unread?: boolean; game?: string | null }) {
  const when = relativeTime(n.created_at, now);
  const target = noticeTarget(n, WEBSITE);
  const parts = noticeParts(n);
  const inner = (
    <>
      <View style={[styles.dot, { opacity: unread ? 1 : 0 }]} />
      <View style={styles.icon}><Icon name={kindIcon(n.kind)} size={20} color={color.cedarDeep} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.body, unread && styles.bodyUnread]} testID={`notice-headline-${n.id}`}>{parts.headline}</Text>
        {parts.detail ? <Text variant="secondary" testID={`notice-detail-${n.id}`}>{parts.detail}</Text> : null}
        {game ? <Text variant="secondary" testID={`notice-game-${n.id}`}>{game}</Text> : null}
        <Text variant="caption">{target ? `${when} · ${target.hint}` : when}</Text>
      </View>
      {target ? <Icon name="chevronRight" size={20} color={color.muted} /> : null}
    </>
  );
  const label = `${unread ? "Unread. " : ""}${noticeText(n)}${game ? `, ${game}` : ""}, ${when}`;
  return target ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={target.hint}
               onPress={() => (target.pathname === "external" ? void Linking.openURL(target.url).catch(() => {})
                 : target.pathname === "/bookings" ? router.push("/bookings") : router.push({ pathname: target.pathname, params: target.params }))}
               style={({ pressed }) => [styles.row, unread && styles.rowUnread, pressed && { opacity: 0.85 }]} testID={`notice-${n.id}`}>
      {inner}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={[styles.row, unread && styles.rowUnread]} testID={`notice-${n.id}`}>{inner}</View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  list: { padding: space.lg, paddingBottom: 48 },
  sep: { height: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  rowUnread: { borderColor: "#BFDFCB" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.redInk },   // the unread mark: notification red (amendment 3)
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.cedarSoft },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: color.ink },
  bodyUnread: { fontFamily: font.semibold },
});

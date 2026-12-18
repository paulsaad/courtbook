import type { ReactNode } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { router, Stack } from "expo-router";
import { Text } from "../components/Text";
import { Icon } from "../components/Icon";
import { Empty, ErrorState, Loading } from "../components/StateView";
import { SignInPrompt } from "../components/SignInPrompt";
import { useSession } from "../lib/session";
import { useConversationList, type ConversationRow as ServerRow } from "../lib/conversations";
import { useSportName } from "../lib/sportNames";
import { Button } from "../components/Button";
import { gameWhen } from "../lib/gameFormat";
import { usePullRefresh } from "../lib/pullRefresh";
import { color, font, radius, space, TOUCH, elevation } from "../lib/theme";

/**
 * Messages (device test 5 Dec, decision: a central inbox, like MATCHi): every game conversation this player can open,
 * as the server lists them (my_conversations, 0121: organiser or accepted, not hidden, not cancelled; newest activity
 * first; pages of 30 loaded as the list scrolls; lib/conversations.ts). The chat itself still checks access when
 * opened. No message text here (notices carry none); opening a conversation marks its messages read on the server, so
 * every device and the Home count agree.
 */
export type Conversation = { id: string; title: string; when: string; club: string; unread: boolean; past: boolean; cancelled: boolean };

/** One server row → what the row shows. The server's order is kept. */
export function conversation(r: ServerRow, now: Date = new Date(), sportName: (code: string) => string = (c) => c): Conversation {
  const w = gameWhen(r.start_at, r.end_at, r.timezone ?? "Asia/Beirut", now);
  return {
    id: r.match_id, title: `${r.sport_name ?? sportName(r.sport)} game`, when: `${w.day} ${w.time}`, club: r.club_name ?? "",
    unread: r.unread === true, past: new Date(r.end_at ?? r.start_at).getTime() < now.getTime(), cancelled: r.status === "cancelled",
  };
}

/** A refresh failed: the last good list stays, and says so (review 5 Dec: never shown as up to date or as read). */
export const STALE_NOTE = "Couldn't refresh your messages. Showing the last update.";

export default function Messages() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const sportName = useSportName();
  const { q, rows, refresh } = useConversationList(signedIn);
  const pull = usePullRefresh(() => [q.refetch()]);
  const page = (body: ReactNode) => <View style={styles.page}><Stack.Screen options={{ title: "Messages" }} />{body}</View>;

  if (session.status === "loading") return page(<Loading label="Checking sign-in" />);
  if (!signedIn) return page(<SignInPrompt title="Your messages" body="Sign in to chat with the players in your games." />);
  if (q.isPending && q.fetchStatus === "paused") return page(<Empty title="You're offline" body="Connect to the internet to see your conversations." />);
  if (q.isPending) return page(<Loading label="Loading conversations" />);
  if (q.isError && !q.data) return page(<ErrorState error={q.error} onRetry={() => void q.refetch()} />);
  const now = new Date();
  const list = rows.map((r) => conversation(r, now, sportName));
  return page(
    <FlatList
      ListHeaderComponent={refresh === "known" ? undefined : (
        <View style={styles.note} testID="messages-stale" accessibilityLiveRegion="polite">
          <Text variant="secondary" style={{ flex: 1 }}>{STALE_NOTE}</Text>
          <Button label="Try again" variant="secondary" onPress={() => void q.refetch()} testID="messages-retry" />
        </View>
      )}
      data={list}
      keyExtractor={(c) => c.id}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
      onEndReachedThreshold={0.5}
      onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage(); }}
      ListFooterComponent={q.isFetchingNextPage ? <Loading label="Loading more conversations" /> : q.isFetchNextPageError ? (
        <View style={styles.note} testID="messages-more-failed">
          <Text variant="secondary" style={{ flex: 1 }}>Couldn't load more conversations.</Text>
          <Button label="Try again" variant="secondary" onPress={() => void q.fetchNextPage()} testID="messages-more-retry" />
        </View>
      ) : undefined}
      ListEmptyComponent={<Empty title="No conversations yet" body="Organise a game or join one to chat with its players." action="Find a game" onAction={() => router.navigate("/games")} />}
      renderItem={({ item }) => <ConversationRow c={item} />}
      testID="messages-list"
    />,
  );
}

export function ConversationRow({ c }: { c: Conversation }) {
  const status = c.cancelled ? "Cancelled" : c.past ? "Played" : null;
  const label = `${c.unread ? "New messages. " : ""}${c.title}, ${c.when}, ${c.club}${status ? `, ${status}` : ""}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Opens the conversation"
               onPress={() => router.push({ pathname: "/chat/[id]", params: { id: c.id } })}
               style={({ pressed }) => [styles.row, c.unread && styles.rowUnread, pressed && { opacity: 0.85 }]} testID={`conversation-${c.id}`}>
      <View style={[styles.dot, { opacity: c.unread ? 1 : 0 }]} />
      <View style={styles.icon}><Icon name="chat" size={20} color={color.cedarDeep} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, c.unread && styles.titleUnread]} numberOfLines={1}>{c.title}</Text>
        <Text variant="secondary" numberOfLines={2}>{`${c.when} · ${c.club}`}</Text>
        {c.unread ? <Text variant="caption" style={styles.newText} testID={`conversation-new-${c.id}`}>New messages</Text>
          : status ? <Text variant="caption">{status}</Text> : null}
      </View>
      <Icon name="chevronRight" size={20} color={color.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  list: { padding: space.lg, paddingBottom: 48, flexGrow: 1 },
  sep: { height: space.sm },
  note: { flexDirection: "row", alignItems: "center", gap: space.md, marginBottom: space.md },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  rowUnread: { borderColor: "#BFDFCB" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.redInk },   // unread: notification red (amendment 3)
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.cedarSoft },
  title: { fontFamily: font.regular, fontSize: 16, lineHeight: 21, color: color.ink },
  titleUnread: { fontFamily: font.semibold },
  newText: { color: color.cedarDeep, fontFamily: font.semibold },
});

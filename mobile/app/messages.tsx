import { tr, DISPLAY_LOCALE } from "../lib/i18n";
import { useQuery } from "@tanstack/react-query";
import { hhmm } from "@shared/time";
import { lessonChatsKey, myLessonChats, type LessonChat } from "../lib/coach/contract";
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
import { isArabic } from "../lib/i18n";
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
    id: r.match_id, title: `${isArabic ? sportName(r.sport) : r.sport_name ?? sportName(r.sport)} game`   /* A11: in Arabic, the admin's Arabic name */, when: `${w.day} ${w.time}`, club: r.club_name ?? "",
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
  // 18 Dec (WS1, s12 0160): lesson chats too, above the games, each with its unread count
  const lessons = useQuery({ queryKey: lessonChatsKey, enabled: signedIn, refetchInterval: 30_000,
    queryFn: async () => { const r = await myLessonChats(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const pull = usePullRefresh(() => [q.refetch(), lessons.refetch()]);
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
      ListHeaderComponent={refresh === "known" && !lessons.data?.length ? undefined : (
        <View>
          {refresh === "known" ? null : (
            <View style={styles.note} testID="messages-stale" accessibilityLiveRegion="polite">
              <Text variant="secondary" style={{ flex: 1 }}>{STALE_NOTE}</Text>
              <Button label="Try again" variant="secondary" onPress={() => void q.refetch()} testID="messages-retry" />
            </View>
          )}
          {lessons.data?.length ? (
            <View style={{ gap: space.sm, marginBottom: space.lg }} testID="messages-lessons">
              <Text variant="label">Lessons</Text>
              {lessons.data.map((c) => <LessonChatRow key={c.lesson_id} c={c} sportName={sportName} />)}
              {list.length ? <Text variant="label" style={{ marginTop: space.sm }}>Games</Text> : null}
            </View>
          ) : null}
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
      ListEmptyComponent={lessons.data?.length ? undefined : <Empty title="No conversations yet" body="Organise a game or join one to chat with its players." action="Find a game" onAction={() => router.navigate("/games")} />}
      renderItem={({ item }) => <ConversationRow c={item} />}
      testID="messages-list"
    />,
  );
}

/** A lesson's chat: sport and time, the coach (or "Your lesson" for the coach), the last message, unread count. */
export function LessonChatRow({ c, sportName }: { c: LessonChat; sportName: (code: string) => string }) {
  const when = `${new Date(c.starts_at).toLocaleDateString(DISPLAY_LOCALE, { timeZone: "Asia/Beirut", weekday: "short", day: "numeric", month: "short" })} ${hhmm(c.starts_at, "Asia/Beirut")}`;
  const title = `${sportName(c.sport)} lesson`;
  const who = c.am_coach ? "Your lesson" : `with ${c.coach_name}`;
  const unread = c.unread > 0;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${unread ? `${c.unread} new. ` : ""}${title}, ${when}, ${who}${c.open ? "" : ", closed"}`} accessibilityHint={tr("Opens the lesson chat")}
               onPress={() => router.push({ pathname: "/lesson-chat/[id]", params: { id: c.lesson_id } })}
               style={({ pressed }) => [styles.row, unread && styles.rowUnread, pressed && { opacity: 0.85 }]} testID={`lesson-chat-${c.lesson_id}`}>
      <View style={[styles.dot, { opacity: unread ? 1 : 0 }]} />
      <View style={styles.icon}><Icon name="chat" size={20} color={color.cedarDeep} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={1}>{title}</Text>
        <Text variant="secondary" numberOfLines={2}>{`${when} · ${tr(who)}`}</Text>
        {c.last_body ? <Text noTranslate variant="caption" numberOfLines={1}>{c.last_body}</Text> : null}
      </View>
      {unread ? <View style={styles.count}><Text style={styles.countText} testID={`lesson-chat-unread-${c.lesson_id}`}>{c.unread > 99 ? "99+" : c.unread}</Text></View> : null}
      <Icon name="chevronRight" size={20} color={color.muted} />
    </Pressable>
  );
}

export function ConversationRow({ c }: { c: Conversation }) {
  const status = c.cancelled ? "Cancelled" : c.past ? "Played" : null;
  const label = `${c.unread ? "New messages. " : ""}${c.title}, ${c.when}, ${c.club}${status ? `, ${status}` : ""}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={tr("Opens the conversation")}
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
  rowUnread: { borderColor: color.cedarSoft2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.redInk },   // unread: notification red (amendment 3)
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.cedarSoft },
  title: { fontFamily: font.regular, fontSize: 16, lineHeight: 21, color: color.ink },
  titleUnread: { fontFamily: font.semibold },
  newText: { color: color.cedarDeep, fontFamily: font.semibold },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: color.redInk, alignItems: "center", justifyContent: "center" },
  countText: { fontFamily: font.semibold, fontSize: 12, color: color.onDark },
});

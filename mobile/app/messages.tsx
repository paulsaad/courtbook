import type { ReactNode } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { router, Stack } from "expo-router";
import { Text } from "../components/Text";
import { Icon } from "../components/Icon";
import { Empty, ErrorState, Loading } from "../components/StateView";
import { SignInPrompt } from "../components/SignInPrompt";
import { useSession } from "../lib/session";
import type { AgendaRow } from "../lib/bookings";
import { chatGames } from "../lib/activity";
import { useConversations, type UnreadState } from "../lib/conversations";
import type { GameDetail } from "../lib/gameTypes";
import { useSportName } from "../lib/sportNames";
import { Button } from "../components/Button";
import { gameWhen } from "../lib/gameFormat";
import { usePullRefresh } from "../lib/pullRefresh";
import { color, font, radius, space, TOUCH } from "../lib/theme";

/**
 * Messages (device test 5 Dec, decision: a central inbox, like MATCHi). Every game conversation this player can open:
 * games they organise or were accepted into (my_agenda; hidden games are not in it). The chat itself still checks
 * access when opened. Unread conversations first, marked; then upcoming games soonest first, then past games newest
 * first. No message text is read here (notices carry none); opening a conversation marks its messages read on the
 * server, so every device and the Home count agree.
 */
export type Conversation = { id: string; title: string; when: string; club: string; unread: boolean; past: boolean; cancelled: boolean; startMs: number };

/**
 * `unread` undefined = not known (still loading, or never read successfully): no conversation is marked either way and
 * the screen says so. `extra`: conversations beyond my_agenda's 200 rows, confirmed by a read of the game
 * (lib/conversations.ts).
 */
export function conversations(agenda: AgendaRow[] | undefined, unread: string[] | undefined, now: Date = new Date(),
                              extra: GameDetail[] = [], sportName: (code: string) => string = (c) => c): Conversation[] {
  const open = chatGames(agenda);
  const u = new Set(unread ?? []);
  const row = (id: string, title: string, startAt: string, endAt: string | null, tz: string, club: string, cancelled: boolean): Conversation => {
    const w = gameWhen(startAt, endAt, tz, now);
    return { id, title, when: `${w.day} ${w.time}`, club, unread: u.has(id),
      past: new Date(endAt ?? startAt).getTime() < now.getTime(), cancelled, startMs: new Date(startAt).getTime() };
  };
  const rows = (agenda ?? []).filter((r) => r.kind === "match" && open.has(r.id)).map((r) =>
    // my_agenda titles a game "<Sport> match"; the app says "game" (design standards v1 §8)
    row(r.id, r.title ? r.title.replace(/\bmatch$/i, "game") : "Game", r.start_at, r.end_at, r.timezone, r.club_name, r.status === "cancelled"));
  const seen = new Set(rows.map((r) => r.id));
  for (const d of extra) {
    if (seen.has(d.match_id)) continue;
    rows.push(row(d.match_id, `${sportName(d.sport)} game`, d.start_at, d.end_at, d.club_timezone ?? "Asia/Beirut", d.club_name ?? "", d.status === "cancelled"));
  }
  return rows.sort((a, b) => (a.unread !== b.unread ? (a.unread ? -1 : 1)
    : a.past !== b.past ? (a.past ? 1 : -1)
    : a.past ? b.startMs - a.startMs : a.startMs - b.startMs));
}

/** One line above the list when the unread state is not the server's latest answer (review 5 Dec: unknown ≠ read). */
export const UNREAD_NOTE: Record<Exclude<UnreadState, "known">, string> = {
  loading: "Checking for new messages…",
  failed: "Couldn't check for new messages.",
  stale: "Couldn't refresh new messages. Showing the last update.",
};

export default function Messages() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const sportName = useSportName();
  const convo = useConversations(signedIn);
  const { agenda, unread } = convo;
  const pull = usePullRefresh(() => [agenda.refetch(), unread.refetch()]);
  const page = (body: ReactNode) => <View style={styles.page}><Stack.Screen options={{ title: "Messages" }} />{body}</View>;

  if (session.status === "loading") return page(<Loading label="Checking sign-in" />);
  if (!signedIn) return page(<SignInPrompt title="Your messages" body="Sign in to chat with the players in your games." />);
  if (agenda.isPending && agenda.fetchStatus === "paused") return page(<Empty title="You're offline" body="Connect to the internet to see your conversations." />);
  if (agenda.isPending) return page(<Loading label="Loading conversations" />);
  if (agenda.isError && !agenda.data) return page(<ErrorState error={agenda.error} onRetry={() => void agenda.refetch()} />);
  const list = conversations(agenda.data, convo.unreadIds, new Date(), convo.extra, sportName);
  const state = convo.unreadState;
  return page(
    <FlatList
      ListHeaderComponent={state === "known" ? undefined : (
        <View style={styles.note} testID={`messages-unread-${state}`} accessibilityLiveRegion="polite">
          <Text variant="secondary" style={{ flex: 1 }}>{UNREAD_NOTE[state]}</Text>
          {state === "loading" ? null : <Button label="Try again" variant="secondary" onPress={() => void unread.refetch()} testID="messages-unread-retry" />}
        </View>
      )}
      data={list}
      keyExtractor={(c) => c.id}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      refreshControl={<RefreshControl {...pull} tintColor={color.cedar} />}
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
        <Text variant="secondary" numberOfLines={1}>{`${c.when} · ${c.club}`}</Text>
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
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line },
  rowUnread: { borderColor: "#BFDFCB" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.red },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.cedarSoft },
  title: { fontFamily: font.regular, fontSize: 16, lineHeight: 21, color: color.ink },
  titleUnread: { fontFamily: font.semibold },
  newText: { color: color.cedarDeep, fontFamily: font.semibold },
});

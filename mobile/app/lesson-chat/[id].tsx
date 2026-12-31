import { tr, DISPLAY_LOCALE } from "../../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Keyboard, Pressable, StyleSheet, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hhmm } from "@shared/time";
import { useCallback } from "react";
import { onScreen } from "../../lib/push/onScreen";
import { Text } from "../../components/Text";
import { Icon } from "../../components/Icon";
import { KeyboardAware } from "../../components/KeyboardAware";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { Avatar } from "../../components/Avatar";
import { confirmBlock, ReportSheet, RulesSheet } from "../../components/game/SafetySheets";
import { useSession } from "../../lib/session";
import { useOnline } from "../../lib/online";
import { afterBlockChange, blockPlayer, reportArgs, reportContent, useAcceptRules } from "../../lib/safety";
import { CHAT_MAX, lessonChatKey, lessonChatsKey, chatMessages, chatRead, chatSend, lessonPhotoVersions, myLessonChats, type ChatMessage } from "../../lib/coach/contract";
import { useSportName } from "../../lib/sportNames";
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH, elevation } from "../../lib/theme";
import { cacheGeneration } from "../../lib/cacheGeneration";
import { unreadKey } from "../../lib/activity";

/**
 * 18 Dec (WS1, s12 0160): a lesson's chat, between the coach and the participants still in it (linked accounts). Open
 * until 7 days after the lesson; then read-only. The same look and rules as a game's chat: report a message, block its
 * author (their messages are hidden for you by the server), the community rules before a first message, no more than
 * 1,000 characters. Read again every 5 s while on screen, and at once after a push; marked read up to the last message.
 */
const TZ = "Asia/Beirut";

export default function LessonChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useSession();
  const me = session.status === "signed-in" ? session.session.user.id : null;
  const online = useOnline();
  const qc = useQueryClient();
  const sportName = useSportName();
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); onScreen.setLesson(id ?? null); return () => { setFocused(false); onScreen.setLesson(null); }; }, [id]));
  const msgs = useQuery({
    queryKey: lessonChatKey(id ?? ""), enabled: !!me && !!id, refetchInterval: focused ? 5000 : false,
    queryFn: async () => { const r = await chatMessages(id!); if (!r.ok) throw Object.assign(new Error(r.text), { code: r.code }); return r.value; },
  });
  const chats = useQuery({ queryKey: lessonChatsKey, enabled: !!me, queryFn: async () => { const r = await myLessonChats(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const photos = useQuery({ queryKey: ["lesson-photos", id], enabled: !!me && !!id, staleTime: 60_000,
    queryFn: async () => { const r = await lessonPhotoVersions(id!); if (!r.ok) throw new Error(r.text); return r.value; } });
  const info = chats.data?.find((c) => c.lesson_id === id);
  const open = info ? info.open : true;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const acceptRules = useAcceptRules();
  const list = useRef<FlatList<ChatMessage>>(null);
  // Keyboard obstruction (as the game chat, 5-6 Dec): the keyboard shrinks the list from the bottom, so the newest
  // messages slid under the composer while typing. A reader at the newest message stays there when the keyboard opens;
  // one reading older messages is left where they are.
  const atBottom = useRef(true);
  useEffect(() => {
    const follow = () => { if (atBottom.current) requestAnimationFrame(() => list.current?.scrollToEnd({ animated: true })); };
    const subs = [Keyboard.addListener("keyboardDidShow", follow), Keyboard.addListener("keyboardDidChangeFrame", follow)];
    return () => subs.forEach((x) => x.remove());
  }, []);
  const last = msgs.data?.[msgs.data.length - 1]?.seq ?? 0;
  const readTo = useRef(0);
  // read up to the last message shown (the Bell row and the unread counts follow on the server)
  useEffect(() => {
    if (!id || !focused || last <= readTo.current) return;
    readTo.current = last;
    void chatRead(id, last).then(() => { void qc.invalidateQueries({ queryKey: lessonChatsKey }); void qc.invalidateQueries({ queryKey: unreadKey }); });
  }, [id, last, focused, qc]);

  const send = async () => {
    if (!id || busy || !text.trim() || text.length > CHAT_MAX) return;
    setBusy(true); setProblem(null);
    const gen = cacheGeneration();
    try {
      const r = await chatSend(id, text);
      if (gen !== cacheGeneration()) return;
      if (!r.ok) { if (r.code === "rules_not_accepted") setRulesOpen(true); else setProblem(r.text); return; }
      setText("");
      await qc.invalidateQueries({ queryKey: lessonChatKey(id) });
      list.current?.scrollToEnd({ animated: true });
    } finally { setBusy(false); }
  };
  const block = (m: ChatMessage) => confirmBlock(m.author_name, async () => {
    const f = await blockPlayer(m.author_id);
    if (f) { setProblem(f.message); return; }
    afterBlockChange(qc);
    setReporting(null);
    void qc.invalidateQueries({ queryKey: lessonChatKey(id ?? "") });
  });

  const title = info ? `${tr(sportName(info.sport))} · ${new Date(info.starts_at).toLocaleDateString(DISPLAY_LOCALE, { timeZone: TZ, day: "numeric", month: "short" })} ${hhmm(info.starts_at, TZ)}` : "Lesson chat";
  const page = (body: React.ReactNode) => <View style={styles.page}><Stack.Screen options={{ title }} />{body}</View>;
  if (session.status === "signed-out") return page(<SignInPrompt title="Lesson chat" body="Sign in to message your coach or your players." />);
  const code = (msgs.error as { code?: string } | null)?.code;
  if (!msgs.data && code === "not_found") return page(<Empty title="Chat not available" body="You're not in this lesson, or it no longer exists." />);
  if (!msgs.data && msgs.error) return page(<ErrorState error={msgs.error} onRetry={() => void msgs.refetch()} />);
  if (!msgs.data && !online) return page(<Empty title="You're offline" body="Connect to the internet to see the chat." />);
  if (!msgs.data) return page(<Loading label="Loading messages" />);

  const over = text.length > CHAT_MAX;
  return page(
    <KeyboardAware>
      <FlatList
        ref={list}
        data={msgs.data}
        keyExtractor={(m) => m.id}
        contentContainerStyle={[styles.list, msgs.data.length === 0 && { flexGrow: 1, justifyContent: "center" }]}
        ListEmptyComponent={<Empty title="No messages yet" body={info?.am_coach ? "Write to the players in this lesson." : "Write to your coach about this lesson."} />}
        onContentSizeChange={() => { if (atBottom.current) list.current?.scrollToEnd({ animated: false }); }}
        onScroll={(e) => { const n = e.nativeEvent; atBottom.current = n.contentOffset.y + n.layoutMeasurement.height >= n.contentSize.height - 48; }}
        scrollEventThrottle={100}
        renderItem={({ item, index }) => {
          const prev = msgs.data![index - 1];
          const first = !prev || prev.author_id !== item.author_id;
          return <Bubble m={item} first={first} photo={photos.data?.get(item.author_id)} onPress={item.mine ? undefined : () => setReporting(item)} />;
        }}
        testID="lesson-chat-list"
      />
      <View style={styles.composer}>
        {problem ? <Text style={styles.problem} accessibilityRole="alert" testID="lesson-chat-problem">{problem}</Text> : null}
        {open ? (
          <View style={styles.inputRow}>
            <TextInput value={text} onChangeText={(t) => { setText(t); if (problem) setProblem(null); }} placeholder={tr(info?.am_coach ? "Message your players" : "Message your coach")}
              placeholderTextColor={color.booked} accessibilityLabel={tr("Message")} multiline maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.input} testID="lesson-chat-input" />
            <Pressable accessibilityRole="button" accessibilityLabel={tr("Send")} accessibilityState={{ disabled: !text.trim() || over || busy, busy }} disabled={!text.trim() || over || busy}
              onPress={() => void send()} style={({ pressed }) => [styles.send, (!text.trim() || over) && styles.sendOff, pressed && { opacity: 0.7 }]} testID="lesson-chat-send">
              <Icon name="send" size={22} color={color.onDark} strokeWidth={2.2} />
            </Pressable>
          </View>
        ) : <Text variant="secondary" testID="lesson-chat-closed">This chat closed 7 days after the lesson. You can still read it.</Text>}
        {open && text.length >= CHAT_MAX - 100 ? <Text variant="caption" style={[{ alignSelf: "flex-end" }, over && { color: color.danger }]}>{text.length}/{CHAT_MAX}</Text> : null}
      </View>
      <ReportSheet key={`report-lesson-message-${me}`} visible={!!reporting} what="message" onClose={() => setReporting(null)}
        onSend={async (choice, n) => { const a = reportArgs(choice, n); return (await reportContent("lesson_message", reporting!.id, a.reason, a.note))?.message ?? null; }}
        onBlock={reporting ? () => block(reporting) : undefined} />
      <RulesSheet visible={rulesOpen} onClose={() => setRulesOpen(false)}
        onAgree={async () => { const f = await acceptRules(); if (!f) { setRulesOpen(false); void send(); } return f?.message ?? null; }} />
    </KeyboardAware>,
  );
}

function Bubble({ m, first, photo, onPress }: { m: ChatMessage; first: boolean; photo?: number; onPress?: () => void }) {
  const who = m.mine ? "You" : m.from_coach ? `${m.author_name} (coach)` : m.author_name;
  const time = hhmm(m.created_at, TZ);
  return (
    <View style={[styles.msgWrap, m.mine ? styles.right : styles.left, first && { marginTop: space.sm }]}>
      {!m.mine && first ? (
        <View style={styles.nameRow}>
          <Avatar id={m.author_id} name={m.author_name} version={photo} size={24} />
          <Text variant="caption" style={styles.name}>{who}</Text>
        </View>
      ) : null}
      <Pressable accessibilityLabel={`${who}, ${time}: ${m.body}`} accessibilityRole={onPress ? "button" : "text"} accessibilityHint={onPress ? "Opens: report or block" : undefined}
        onPress={onPress} onLongPress={onPress} delayLongPress={350} style={[styles.bubble, m.mine ? styles.mine : styles.theirs]} testID={`lesson-msg-${m.id}`}>
        <Text noTranslate style={[styles.body, m.mine && styles.onMine]}>{m.body}</Text>
      </Pressable>
      <Text variant="caption">{time}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  list: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: 2 },
  msgWrap: { maxWidth: "82%", gap: 2, marginTop: 2 },
  left: { alignSelf: "flex-start" },
  right: { alignSelf: "flex-end", alignItems: "flex-end" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { color: color.ink, fontFamily: font.semibold },
  bubble: { paddingHorizontal: space.md, paddingVertical: space.sm + 2, borderRadius: radius.lg, minHeight: TOUCH - 4, minWidth: 64, justifyContent: "center" },
  mine: { backgroundColor: color.cedar },
  onMine: { color: color.onDark },
  theirs: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, ...elevation.card },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: color.ink },
  composer: { borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.card, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm, gap: space.xs },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  input: { flex: 1, minHeight: TOUCH, maxHeight: 5 * 22 + 20, backgroundColor: color.ground, borderRadius: radius.md, paddingHorizontal: space.md, paddingTop: 12, paddingBottom: 12, fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: color.ink },
  send: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: color.cedar, alignItems: "center", justifyContent: "center" },
  sendOff: { backgroundColor: color.booked },
  problem: { color: color.danger },
});

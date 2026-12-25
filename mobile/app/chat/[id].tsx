import { tr } from "../../lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Keyboard, Pressable, StyleSheet, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { onScreen } from "../../lib/push/onScreen";
import { hhmm } from "@shared/time";
import { Text } from "../../components/Text";
import { KeyboardAware } from "../../components/KeyboardAware";
import { Icon } from "../../components/Icon";
import { Button } from "../../components/Button";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { useSession } from "../../lib/session";
import { useNameGate } from "../../components/NameSheet";
import { useOnline } from "../../lib/online";
import { gameKeys, useGame } from "../../lib/games";
import { gameWhen } from "../../lib/gameFormat";

import { activityKey, conversationsKey, NoAccess, refreshActivityList, refreshCounts, useMarkGameRead, useScreenVisible } from "../../lib/activity";
import { useGameActions } from "../../lib/gameActions";
import { ALONE_HINT, CHAT_AVAILABLE, chatKey, chatRows, COUNTER_FROM, deviceTimeZone, composerState, MESSAGE_MAX, useChat, useChatActions, type ChatData, type ChatMessage, type ChatRow, highestSeq, readThrough, anonymous, canReportOrBlock } from "../../lib/chat";
import { afterBlockChange, blockPlayer, reportContent, useAcceptRules, useRulesAccepted, useSafety, reportArgs } from "../../lib/safety";
import { confirmBlock, ReportSheet, RulesSheet } from "../../components/game/SafetySheets";
import { Avatar } from "../../components/Avatar";
import { useMatchPhotoVersions } from "../../lib/playerPhoto";
import { useQueryClient } from "@tanstack/react-query";
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH, elevation } from "../../lib/theme";
import { useSportName } from "../../lib/sportNames";
import { recoverFromAuthFailure } from "../../lib/authRecovery";
import { cacheGeneration } from "../../lib/cacheGeneration";

/**
 * Game chat (docs/m3/04-ux-spec.md §4.5, J8). For the organiser and accepted players; everything it
 * may show or send is decided by the database (lib/chat.ts). Opens at the newest message; new
 * messages while reading older ones show a "New messages" pill instead of moving the list.
 */
export default function Chat() {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const { id } = useLocalSearchParams<{ id: string }>();
  // foreground pushes: no banner for the chat being read (0.8.0 plan §3.3)
  useFocusEffect(useCallback(() => { onScreen.setChat(id ?? null); return () => onScreen.setChat(null); }, [id]));
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const me = signedIn ? session.session.user.id : null;
  const nameGate = useNameGate(me);
  const online = useOnline();
  const game = useGame(id, { signedIn });
  const d = game.data;
  const member = !!d && (d.i_organize || d.my_status === "accepted");
  // Main's one access rule: the server refuses the conversation (no_access) when the game is cancelled, hidden, or the
  // player left, was removed or declined. Then this screen stops reading and marking, the messages leave the phone,
  // and the game is read again. Kept per account and game (another account or game starts afresh).
  const accessKey = `${me ?? ""}:${id ?? ""}`;
  const [deniedFor, setDeniedFor] = useState<string | null>(null);
  const denied = deniedFor === accessKey;
  const chat = useChat(id ?? "", CHAT_AVAILABLE && signedIn && member && !denied);
  // B3: pictures only for members, and only those the database lets this player see
  const photos = useMatchPhotoVersions(id, signedIn && member);
  const actions = useChatActions(id ?? "", me, null);
  const gameActions = useGameActions(id ?? "", { available: CHAT_AVAILABLE });
  // every unread notice of this game, on the server (not only the newest 50 loaded here), and the bell's count after
  // review 5 Dec: only while the chat is visible, after a read of it that succeeded during this visit, with the player
  // still a member on a successful read of the game, and only what has been shown (up to the highest message number loaded; 0121)
  const shownOk = chat.status === "success" && game.status === "success" && member;
  // Read-through (Main's contract; ChatGPT's #279 reviews): the chat counts as read only while the END of the thread
  // (the highest message number loaded) is on screen, the screen is focused and the app in front, for the account the
  // screen was opened for. Visibility callbacks that arrive while hidden or backgrounded are only remembered: what is on
  // screen counts when the chat is shown again. Rows carry their owner (account:game), so a late callback from another
  // account's list counts for nothing. Never lowered; another account or game starts from nothing.
  const viewKey = `${me ?? ""}:${id ?? ""}`;
  const [viewed, setViewed] = useState<{ key: string; seq: number | null }>({ key: viewKey, seq: null });
  const viewedSeq = viewed.key === viewKey ? viewed.seq : null;
  const viewKeyRef = useRef(viewKey);
  viewKeyRef.current = viewKey;
  const shownNow = useScreenVisible();
  const lastViewable = useRef<{ item?: unknown; isViewable?: boolean }[]>([]);
  const endRef = useRef<number | null>(null);
  endRef.current = highestSeq(chat.data?.messages);
  const acceptView = useRef<() => void>(() => {});
  acceptView.current = () => {
    if (!shownNow.isOn()) return;                       // hidden, under another screen, or in the background
    const key = viewKeyRef.current;
    const top = readThrough(lastViewable.current, key, endRef.current);
    if (top === null) return;
    setViewed((v) => (v.key === key && v.seq !== null && v.seq >= top ? v : { key, seq: top }));
  };
  const onViewable = useRef(({ viewableItems }: { viewableItems: { item?: unknown; isViewable?: boolean }[] }) => {
    lastViewable.current = viewableItems;
    acceptView.current();
  }).current;
  // shown again (back to the front, or the screen on top closed): what is on screen now counts
  useEffect(() => { if (shownNow.on) acceptView.current(); }, [shownNow.on, shownNow.since]);
  useEffect(() => { lastViewable.current = []; }, [viewKey]);
  // rechecked right before the read-through is sent (Main's contract): same account and game, access not lost, the
  // end of the thread still on screen
  const lostRef = useRef(false);
  const stillValid = () => !lostRef.current && viewKeyRef.current === viewKey
    && readThrough(lastViewable.current, viewKeyRef.current, endRef.current) !== null;
  // Either refusal (the message read or the read-through answering no_access) closes the chat at once: reading and
  // marking stop, this game's messages leave the phone, and the game, the inbox and the counts are read again.
  const qcChat = useQueryClient();
  const deny = () => {
    if (!id) return;
    lostRef.current = true;
    setDeniedFor(accessKey);
    qcChat.removeQueries({ queryKey: chatKey(id) });
    void qcChat.invalidateQueries({ queryKey: gameKeys.detail(id) });
    refreshActivityList(qcChat); refreshCounts(qcChat);            // the list and both counts (folded)
    void qcChat.invalidateQueries({ queryKey: conversationsKey });   // the inbox
  };
  useMarkGameRead(id, { ok: shownOk && !denied, at: Math.min(chat.dataUpdatedAt, game.dataUpdatedAt), uptoSeq: viewedSeq, stillValid, onNoAccess: deny }, signedIn, "chat");
  // Removed while the chat is open: the game's own read can also say so first; this game's messages leave the phone.
  const lostAccess = (game.status === "success" && !member) || denied;   // removed, left, the game gone, or refused
  lostRef.current = lostAccess || chat.error instanceof NoAccess;
  const refused = chat.error instanceof NoAccess;
  const denyRef = useRef(deny);
  denyRef.current = deny;
  useEffect(() => { if (refused && !denied) denyRef.current(); }, [refused, denied]);
  useEffect(() => { if (lostAccess && id) qcChat.removeQueries({ queryKey: chatKey(id) }); }, [lostAccess, id, qcChat]);
  const [text, setText] = useState("");
  // The draft belongs to the account that typed it: if another account signs in over this screen (after a session
  // ended), it starts empty. The same account keeps its words.
  const draftOwner = useRef(me);
  useEffect(() => {
    if (me && draftOwner.current && me !== draftOwner.current) setText("");
    if (me) draftOwner.current = me;
  }, [me]);
  const [problem, setProblem] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  // P5 (5 Dec): the report sheet belongs to the account that opened it (closed, and started again, on a switch)
  const [reportFor, setReportFor] = useState(me);
  if (reportFor !== me) { setReportFor(me); setReporting(null); }
  const [rulesOpen, setRulesOpen] = useState(false);
  const safety = useSafety(signedIn);
  const rules = useRulesAccepted(safety.available && member);
  const acceptRules = useAcceptRules();
  const qc = useQueryClient();
  const reloadChat = () => { qc.setQueryData<ChatData>(chatKey(id ?? ""), (x) => (x ? { ...x, fullAt: 0 } : x)); void chat.refetch(); };
  const list = useRef<FlatList<ChatRow>>(null);
  const lastCount = useRef(0);
  // The keyboard shrinks the list from the bottom (KeyboardAware adds padding) without changing its content, so the
  // newest messages slid under the composer while typing (keyboard obstruction, device reports 5-6 Dec). A reader who
  // was at the newest message stays there when the keyboard opens; one reading older messages is left where they are.
  const atBottomNow = useRef(true);
  atBottomNow.current = atBottom;
  useEffect(() => {
    const follow = () => { if (atBottomNow.current) requestAnimationFrame(() => list.current?.scrollToEnd({ animated: true })); };
    const subs = [Keyboard.addListener("keyboardDidShow", follow), Keyboard.addListener("keyboardDidChangeFrame", follow)];
    return () => subs.forEach((s) => s.remove());
  }, []);
  const tz = d?.club_timezone ?? "Asia/Beirut";          // the game's own times (title)
  const msgTz = useMemo(() => deviceTimeZone(tz), [tz]);   // when messages were sent: the phone's time
  const messages = chat.data?.messages ?? [];
  // each message row carries its owner (account:game) for the read-through (above)
  const rows = useMemo(() => chatRows(messages, msgTz).map((r) => (r.kind === "msg" ? { ...r, owner: viewKey } : r)), [messages, msgTz, viewKey]);
  const alone = !!d && d.i_organize && d.joined === 0;

  // new messages: followed when at the bottom (onContentSizeChange), otherwise counted for the pill
  useEffect(() => {
    const added = messages.slice(lastCount.current).filter((m) => m.profile_id !== me).length;
    if (lastCount.current > 0 && !atBottom && added > 0) setUnseen((n) => n + added);
    lastCount.current = messages.length;
  }, [messages, me]); // eslint-disable-line react-hooks/exhaustive-deps

  const w = d ? gameWhen(d.start_at, d.end_at, tz) : null;
  const title = d && w ? `${sportLabel(d.sport)} · ${w.day.split(" ")[0]} ${w.time.split("–")[0]}` : "Chat";
  const page = (body: React.ReactNode) => (
    <View style={styles.page}>
      <Stack.Screen options={{
        title,
        headerTitle: () => (
          <View accessibilityRole="header">
            <Text variant="strong" numberOfLines={1}>{title}</Text>
            {d?.club_name ? <Text variant="caption" numberOfLines={1}>{d.club_name}</Text> : null}
          </View>
        ),
        headerRight: d ? () => (
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Game details")} hitSlop={8} onPress={() => router.navigate({ pathname: "/game/[id]", params: { id: d.match_id } })} style={styles.headerAction}>
            <Text style={styles.headerActionText} maxFontSizeMultiplier={1.3}>Game</Text>
          </Pressable>
        ) : undefined,
      }} />
      {body}
    </View>
  );

  if (session.status === "signed-out") return page(<SignInPrompt title="Sign in to see the chat" body="Chat is for the players in a game." />);
  if (!CHAT_AVAILABLE) return page(<Empty title="Not in the app yet" body="Chat arrives in a later update." />);
  // Offline before the first answer: React Query pauses the read and resumes it on reconnect (Games, #141).
  if (game.isPending && game.fetchStatus === "paused") return page(<Empty title="You're offline" body="Connect to the internet to see the chat." />);
  if (game.isPending) return page(<Loading label="Loading the chat" />);
  // Only a first load that failed is an error page: a game refresh that fails (the game is re-read every few seconds)
  // keeps the messages and what the player is typing on screen (React Query keeps the data), as #144 does for bookings.
  if (game.isError && !game.data) return page(<ErrorState error={game.error} onRetry={() => void game.refetch()} />);
  // Reached from an old notice, or after being removed: no access, and a way to the game (A17 acceptance, 2 Dec).
  // refused by the server while still listed as a member: the chat is closed (cancelled) or hidden
  if (d && member && denied) return page(<Empty title="This chat isn't available" body={d.status === "cancelled" ? "This game was cancelled, so its chat is closed." : "You no longer have access to this chat."}
    action="Open the game" onAction={() => router.replace({ pathname: "/game/[id]", params: { id: id! } })} />);
  if (!d || !member) return page(<Empty title="Chat is for the players in this game" body={d ? "You're no longer in this game." : "This game is no longer available."}
    action={d ? "Open the game" : undefined} onAction={d ? () => router.replace({ pathname: "/game/[id]", params: { id: id! } }) : undefined} />);

  const state = composerState({ member, cancelled: d.status === "cancelled", finished: d.finished }, online);
  const send = async (rulesJustAccepted = false) => {
    const body = text.trim();
    if (!body || body.length > MESSAGE_MAX || !state.canSend) return;
    if (!nameGate.check("chat")) return;   // a name before chatting; the typed message stays, nothing is sent
    // M3-S: the community rules, once, before the first message
    if (safety.available && !rulesJustAccepted && rules.data === false) { setRulesOpen(true); return; }
    setText(""); setProblem(null);
    // P5 (5 Dec): the account changed while this was in flight (A to B, A out and in, A to B to A): the cache generation
    // moved on. The composer now belongs to that session: the old send's words, errors and sign-out stay out of it.
    const gen = cacheGeneration();
    const who = draftOwner.current;
    const { id: mid, out } = await actions.send(body);
    if (gen !== cacheGeneration() || draftOwner.current !== who) { if (out.kind !== "sent") actions.discard(mid); return; }
    if (out.kind === "failed" && !out.retry) {
      // refused (too fast, game cancelled, no longer in it): the message was not saved
      actions.discard(mid);
      if (out.failure.reason === "rules_not_accepted") { setText(body); setRulesOpen(true); return; }
      setText(body);
      setProblem(out.failure.message);
    }
    if (out.kind === "signed-out") {
      // The session ended (revoked, e.g. "Sign out everywhere" on another phone): nothing was saved. Keep the words,
      // drop the bubble that would say "Sending" forever, and sign in again over this chat (as every read does).
      actions.discard(mid);
      setText(body);
      void recoverFromAuthFailure(gen);
    }
  };
  const block = (m: ChatMessage) => confirmBlock(m.name, async () => {
    const f = await blockPlayer(m.profile_id);
    if (f) setProblem(f.message); else { afterBlockChange(qc); reloadChat(); }
  });
  /** What a long press does on this message, as a screen-reader action (null: nothing). Mirrors onLong below. A custom
   *  action name, not the standard "longpress": React Native documents that one as Android-only, and on Android maps it to
   *  the system long-click. Custom actions are listed under their label by both TalkBack and VoiceOver (review of #161, 2 Dec). */
  const longAction = (m: ChatMessage): { name: string; label: string } | null => {
    if (m.local) return null;
    if (m.profile_id !== me) return canReportOrBlock(m, me) && safety.available && !m.blocked ? { name: "reportOrBlock", label: "Report or block" } : null;
    return m.deleted ? null : { name: "delete", label: "Delete message" };
  };
  const onLong = (m: ChatMessage) => {
    if (m.local) return;
    if (m.profile_id !== me) {
      // report and block: migration M3-S (off until it is applied); never on a deleted message (Main's review, 25 Dec)
      if (!canReportOrBlock(m, me) || !safety.available || m.blocked) return;
      Alert.alert(m.name ?? "Player", undefined, [
        { text: "Report message", onPress: () => setReporting(m) },
        { text: `Block ${m.name ?? "player"}`, style: "destructive", onPress: () => block(m) },
        { text: "Cancel", style: "cancel" },
      ]);
      return;
    }
    if (m.deleted) return;
    Alert.alert("Delete this message?", "Players will see “Message deleted”.", [
      { text: "Keep", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => { const gen = cacheGeneration(); const f = await actions.remove(m.id); if (f && gen === cacheGeneration()) setProblem(f.message); } },
    ]);
  };
  const deleteConversation = () => Alert.alert("Delete this conversation?", "It's removed for you only. The other players keep it.", [
    { text: "Keep", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: async () => {
      const gen = cacheGeneration();
      const out = await gameActions.run({ kind: "hide", hidden: true });
      if (gen !== cacheGeneration()) return;   // another account now: no navigation or message from the old request
      if (out.kind === "done") router.back();
      else if (out.kind === "signed-out") void recoverFromAuthFailure(gen);
      else setProblem(out.failure.message);
    } },
  ]);

  const body = (() => {
    if (!chat.data && chat.error) return <ErrorState error={chat.error} onRetry={() => void chat.refetch()} />;
    if (!chat.data && !online) return <Empty title="You're offline" body="Connect to the internet to see the chat." />;
    if (!chat.data) return <Loading label="Loading messages" />;
    return null;
  })();

  return page(
    <KeyboardAware>
      {nameGate.sheet}
      {body ?? (
        <View style={{ flex: 1 }}>
          <FlatList
            ref={list}
            data={rows}
            keyExtractor={(r) => r.key}
            contentContainerStyle={[styles.list, rows.length === 0 && { flexGrow: 1, justifyContent: "center" }]}
            ListEmptyComponent={<Empty title="No messages yet" body={alone ? ALONE_HINT : "Say hello to the players in this game."} />}
            ListHeaderComponent={alone && rows.length > 0 ? <Text variant="caption" style={styles.day} testID="chat-alone">{ALONE_HINT}</Text> : undefined}
            onContentSizeChange={() => { if (atBottom) list.current?.scrollToEnd({ animated: false }); }}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const bottom = contentOffset.y + layoutMeasurement.height >= contentSize.height - 48;
              if (bottom !== atBottom) setAtBottom(bottom);
              if (bottom && unseen) setUnseen(0);
            }}
            scrollEventThrottle={100}
            renderItem={({ item }) => item.kind === "day"
              ? <Text variant="caption" style={styles.day} accessibilityRole="header">{item.label}</Text>
              : <Bubble r={item} mine={item.m.profile_id === me} photo={photos.data?.get(item.m.profile_id)} tz={msgTz} onLong={onLong} longAction={longAction(item.m)} onRetry={(mid) => void actions.retry(mid)} />}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={VIEWABILITY}
            testID="chat-list"
          />
          {unseen > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${unseen} new ${unseen === 1 ? "message" : "messages"}. Show them`} style={styles.pill}
                       onPress={() => { list.current?.scrollToEnd({ animated: true }); setUnseen(0); }}>
              <Text style={styles.pillText}>New messages ↓</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      <View style={[styles.composer, { paddingBottom: space.sm }]}>
        {problem ? <Text style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="chat-problem">{problem}</Text> : null}
        {state.canSend ? (
          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={(t) => { setText(t); if (problem) setProblem(null); }}
              placeholder={tr("Message the group")}
              placeholderTextColor={color.booked}
              accessibilityLabel={tr("Message the group")}
              multiline
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={styles.input}
              testID="chat-input"
            />
            <Pressable
              accessibilityRole="button" accessibilityLabel={tr("Send")}
              accessibilityState={{ disabled: !text.trim() || text.length > MESSAGE_MAX }}
              disabled={!text.trim() || text.length > MESSAGE_MAX}
              onPress={() => void send()}
              style={({ pressed }) => [styles.send, (!text.trim() || text.length > MESSAGE_MAX) && styles.sendOff, pressed && { opacity: 0.7 }]}
              testID="chat-send"
            >
              <Icon name="send" size={22} color={color.onDark} strokeWidth={2.2} />
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <Text variant="secondary" testID="chat-readonly">{state.reason}</Text>
            {state.canDeleteConversation ? <Button label="Delete conversation" variant="secondary" onPress={deleteConversation} /> : null}
          </View>
        )}
        {state.canSend && text.length >= COUNTER_FROM ? (
          <Text variant="caption" style={[styles.counter, text.length > MESSAGE_MAX && { color: color.danger }]} accessibilityLiveRegion="polite">{text.length}/{MESSAGE_MAX}</Text>
        ) : null}
      </View>
      {safety.available ? (
        <ReportSheet key={`report-message-${me}`} visible={!!reporting} what="message" onClose={() => setReporting(null)}
                     onSend={async (choice, n) => { const a = reportArgs(choice, n); return (await reportContent("message", reporting!.id, a.reason, a.note))?.message ?? null; }}
                     onBlock={reporting ? () => block(reporting) : undefined} />
      ) : null}
      {/* always there: the server may ask for the rules (0074) before this app knows it has them */}
      <RulesSheet visible={rulesOpen} onClose={() => setRulesOpen(false)}
                  onAgree={async () => { const f = await acceptRules(); if (!f) { setRulesOpen(false); void send(true); } return f?.message ?? null; }} />
    </KeyboardAware>,
  );
}

/** A message counts as seen when at least half of it is on screen. */
const VIEWABILITY = { itemVisiblePercentThreshold: 50 };

function Bubble({ r, mine, photo, tz, onLong, longAction, onRetry }: { r: Extract<ChatRow, { kind: "msg" }>; mine: boolean; photo?: number; tz: string; onLong: (m: ChatMessage) => void; longAction: { name: string; label: string } | null; onRetry: (id: string) => void }) {
  const { m } = r;
  const who = mine ? "You" : m.name ?? "Player";
  const time = hhmm(m.created_at, tz);
  // "failed" is only ever a send with no answer (a refused send is discarded): it may have arrived, and tapping resends
  // the same id, which the database counts as sent (lib/chat.ts). So not "Not sent" (review of #159, 2 Dec).
  const status = m.local === "sending" ? "Sending…" : m.local === "failed" ? "Couldn't confirm it was sent. Tap to retry." : null;
  const shown = m.deleted ? "Message deleted" : m.blocked ? "Message from a player you blocked" : m.body;
  const spoken = `${who}, ${time}: ${shown}${status ? `. ${status}` : ""}`;
  return (
    <View style={[styles.msgWrap, mine ? styles.right : styles.left, r.first && { marginTop: space.sm }]}>
      {!mine && r.first ? (
        <View style={styles.nameRow}>
          {/* WS15: a deleted message of someone else shows no picture of its author (the name is already withheld, 0171) */}
          <Avatar id={anonymous(m) ? `#${m.id}` : m.profile_id} name={anonymous(m) ? null : m.name} version={m.blocked || anonymous(m) ? null : photo} size={24} />
          <Text variant="caption" style={styles.name}>{who}</Text>
        </View>
      ) : null}
      <Pressable
        accessibilityLabel={spoken}
        // A failed message is a button (tap to resend). Delete, report and block — long press only for touch — are also
        // custom named actions, so TalkBack and VoiceOver users reach them from the actions menu (release pass, 1 Dec).
        // a message with nothing to do (sending, deleted) is read as text, not as an unnamed control (a11y audit, 7 Dec)
        accessibilityRole={m.local === "failed" || longAction ? "button" : "text"}
        accessibilityHint={m.local === "failed" ? "Sends it again" : longAction ? `Opens: ${longAction.label}` : undefined}
        accessibilityActions={longAction ? [longAction] : undefined}
        onAccessibilityAction={(e) => { if (longAction && e.nativeEvent.actionName === longAction.name) onLong(m); }}
        onLongPress={() => onLong(m)}
        // A tap opens the same choices as a long press (report or block, or delete for your own message), which some
        // players found hard to hold on a short incoming message (A17 acceptance, 2 Dec). Nothing happens without a
        // second, explicit choice: delete and block each ask first. A failed message's tap still sends it again.
        onPress={m.local === "failed" ? () => onRetry(m.id) : longAction ? () => onLong(m) : undefined}
        delayLongPress={350}
        style={[styles.bubble, mine ? styles.mine : styles.theirs, m.local === "failed" && styles.failed]}
        testID={`msg-${m.id}`}
      >
        <Text noTranslate={!(m.deleted || m.blocked)} style={m.deleted || m.blocked ? [styles.deleted, mine && m.local !== "failed" && styles.onMine] : [styles.body, mine && m.local !== "failed" && styles.onMine]}>{shown}</Text>
      </Pressable>
      {status ? <Text variant="caption" style={m.local === "failed" ? { color: color.danger } : undefined}>{status}</Text>
        : r.last ? <Text variant="caption">{time}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  list: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: 2 },
  day: { alignSelf: "center", marginVertical: space.md, color: color.muted },
  msgWrap: { maxWidth: "82%", gap: 2, marginTop: 2 },
  left: { alignSelf: "flex-start" },
  right: { alignSelf: "flex-end", alignItems: "flex-end" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { color: color.ink, fontFamily: font.semibold },
  // At least 44 × 64: a one-word message is as easy to press and hold as a long one (A17 acceptance, 2 Dec).
  bubble: { paddingHorizontal: space.md, paddingVertical: space.sm + 2, borderRadius: radius.lg, minHeight: TOUCH - 4, minWidth: 64, justifyContent: "center" },
  // Direction A+ (shared spec): my messages on emerald with white words (12.2:1), the others' on white cards
  mine: { backgroundColor: color.cedar },
  onMine: { color: color.onDark },
  theirs: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, ...elevation.card },
  failed: { borderWidth: 1, borderColor: color.danger, backgroundColor: color.dangerSoft },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: color.ink },
  // Not italic: no italic face is loaded, and Android's faked slant draws wider than the text was measured, so the
  // last word wrapped out of sight ("Message deleted" showed "Message"; A17 acceptance, 2 Dec). Muted and upright.
  deleted: { fontFamily: font.regular, fontSize: 15, lineHeight: 20, color: color.muted },
  pill: {
    position: "absolute", bottom: space.md, alignSelf: "center", backgroundColor: color.card, borderRadius: radius.pill,
    borderWidth: 1, borderColor: color.line, paddingHorizontal: space.lg, minHeight: 40, justifyContent: "center",
  },
  pillText: { fontFamily: font.semibold, fontSize: 15, color: color.ink },
  composer: { borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.card, paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.xs },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  input: {
    flex: 1, minHeight: TOUCH, maxHeight: 5 * 22 + 20, backgroundColor: color.ground, borderRadius: radius.md,
    paddingHorizontal: space.md, paddingTop: 12, paddingBottom: 12, fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: color.ink,
  },
  send: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: color.cedar, alignItems: "center", justifyContent: "center" },
  sendOff: { backgroundColor: color.booked },
  counter: { alignSelf: "flex-end" },
  problem: { color: color.danger },
  headerAction: { minHeight: TOUCH, justifyContent: "center", paddingHorizontal: space.xs },
  headerActionText: { fontFamily: font.semibold, fontSize: 16, color: color.cedarDeep },
});

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ReportFlagButton } from "../../components/ReportRow";
import { Alert, View } from "react-native";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Button } from "../../components/Button";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { GameDetailView, type DetailHandlers } from "../../components/game/GameDetailView";
import { useMatchPhotoVersions } from "../../lib/playerPhoto";
import { BookingPicker } from "../../components/game/BookingPicker";
import { ManageSheet } from "../../components/game/ManageSheet";
import { ReportSheet } from "../../components/game/SafetySheets";
import { blockedNotice, reportContent, useBlockedPlayers, reportArgs, PHOTO_REPORT } from "../../lib/safety";
import { useGamePeople } from "../../lib/games";
import { useNameGate } from "../../components/NameSheet";
import { useSession } from "../../lib/session";
import { useGameScreen } from "../../lib/gameScreens";
import { useScreenNotices } from "../../lib/activity";
import { SeenProvider, useSeenScreen } from "../../lib/seenScreen";
import { gameRegion } from "../../lib/seenMap";
import { haptic } from "../../lib/haptics";
import { onScreen } from "../../lib/push/onScreen";
import { PushExplainer } from "../../components/PushExplainer";
import type { ActionOutcome, GameAction } from "../../lib/gameActions";
import { NOT_AVAILABLE, organiserActions } from "../../lib/gameState";
import { color, space } from "../../lib/theme";
import { NO_COURT } from "../../lib/gameFormat";
import { recoverFromAuthFailure } from "../../lib/authRecovery";
import { cacheGeneration } from "../../lib/cacheGeneration";

/** Asks each sentence in turn (GR-10: no court, level outside the range); resolves true only if all are accepted. */
function confirmAll(sentences: string[], okLabel: string): Promise<boolean> {
  return sentences.reduce<Promise<boolean>>((prev, text) => prev.then((ok) => !ok ? false : new Promise((resolve) =>
    Alert.alert("Before you go ahead", text, [
      { text: "Not now", style: "cancel", onPress: () => resolve(false) },
      { text: okLabel, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }))), Promise.resolve(true));
}
function confirm(title: string, text: string, okLabel: string, destructive = false): Promise<boolean> {
  return new Promise((resolve) => Alert.alert(title, text, [
    { text: "Not now", style: "cancel", onPress: () => resolve(false) },
    { text: okLabel, style: destructive ? "destructive" : "default", onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

/**
 * Game (approved Stitch exports 26–30; docs/m3/04-ux-spec.md §4.4). Reads match_detail (0067) and,
 * for the organiser and accepted players only, match_participants — both under the player's own
 * session, so the database decides what this person may see. Game actions are on against the staging
 * and live databases, where 0067–0075 are applied (SCREEN_FEATURES.writes, GAME_WRITES_AVAILABLE);
 * elsewhere no handler is passed and no action control is drawn.
 */
export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const me = signedIn ? session.session.user.id : null;
  const screen = useGameScreen(id, { signedIn });
  const photos = useMatchPhotoVersions(id, signedIn);
  // Opening a game marks its notices read (§5.7), as the website's Activity does.
  // every unread notice of this game, on the server (not only the newest 50 loaded here), and the bell's count after
  // only while this screen is visible, and only after reading the game again (review 5 Dec)
  // 0.8.0 read rules (Option A): opening the game marks nothing. Each notice is read when ITS content has been on screen
  // (lib/seenMap.ts): a join request by its requester's row, a status change by the status card, and so on.
  const screenNotices = useScreenNotices("game", id, signedIn && screen.load.kind === "ready", me);
  const seenNotices = useMemo(() => screenNotices.data?.rows.map((n) => ({ id: n.id, rev: n.rev, region: gameRegion(n) })), [screenNotices.data]);
  const seen = useSeenScreen({ notices: seenNotices, noticesOwner: screenNotices.data?.owner, readVia: "app-game", scope: "game" });
  // a light haptic when a NEW join request arrives while the game is open (not for the ones there on opening)
  const requestsNew = [...seen.ctx.newRegions].filter((r) => r.startsWith("request:")).length;
  const shownRequests = useRef<number | null>(null);
  useEffect(() => {
    if (shownRequests.current !== null && requestsNew > shownRequests.current) haptic.select();
    shownRequests.current = requestsNew;
  }, [requestsNew]);
  const nameGate = useNameGate(me);   // a name before joining (decision D/F); never performs the join itself
  const [picking, setPicking] = useState(false);
  const [managing, setManaging] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [justJoined, setJustJoined] = useState(false);
  const [photoOf, setPhotoOf] = useState<{ profile_id: string; name: string | null } | null>(null);
  // foreground pushes: no banner for a join request of the game on screen (it is highlighted here instead), and
  // only while the game itself is in view: a sheet over it (manage, report, booking picker) or a blur clears it
  const covered = picking || managing || reporting || photoOf !== null;
  useFocusEffect(useCallback(() => { onScreen.setGame(covered ? null : id ?? null); return () => onScreen.setGame(null); }, [id, covered]));
  // P5 (5 Dec): every sheet opened here belongs to the account that opened it. Another account signing in over the
  // screen closes them, and the report sheets start again (key) so a note typed by one account is never sent by another.
  const [sheetsFor, setSheetsFor] = useState(me);
  if (sheetsFor !== me) { setSheetsFor(me); setPicking(false); setManaging(false); setReporting(false); setPhotoOf(null); }
  const d = screen.detail;
  // M3-S: tell the blocker when someone they blocked is in this game (names are visible to members only)
  const blocked = useBlockedPlayers(screen.safety.available);
  const people = useGamePeople(id, { signedIn, visible: !!d && (d.i_organize || d.my_status === "accepted") });
  const notice = d ? blockedNotice(people.data, blocked.data, me, d.i_organize) : null;

  if (session.status === "signed-out") {
    return <View style={{ flex: 1 }}><Stack.Screen options={{ title: "Game" }} /><SignInPrompt title="Sign in to see this game" body="Games are shown to signed-in players." /></View>;
  }
  const page = (body: ReactNode) => <View style={{ flex: 1, backgroundColor: color.ground }}><Stack.Screen options={{ title: "Game" }} />{body}</View>;

  switch (screen.load.kind) {
    case "loading": return page(<Loading label="Loading the game" />);
    case "offline-empty": return page(<Empty title="You're offline" body="Connect to the internet to see this game." />);
    case "error": return page(<ErrorState error={screen.load.failure} onRetry={screen.refetch} />);
    case "unavailable": return page(<Empty title="Not in the app yet" body={screen.load.message} />);
    case "not-visible":
      return page(
        <View style={{ padding: space.lg }}>
          <Empty title="Game not available" body={NOT_AVAILABLE} />
          <Button label="Find a game" variant="secondary" onPress={() => router.navigate("/games")} />
        </View>,
      );
    case "signed-out": return null;
    case "ready": break;
  }
  if (!d || !screen.sections) return null;

  // ---- actions: only built when the switch is on (M3-H approved and applied) ----
  // 5 Dec review: an answer that arrives after the account changed (cache generation) tells this screen nothing:
  // no alert about another account's game, and no sign-out of the new session
  const run = async (a: GameAction) => {
    const gen = cacheGeneration(); const o = await screen.actions.run(a);
    if (gen !== cacheGeneration()) return;
    report(o, gen);
    if (a.kind === "join" && o.kind === "done") setJustJoined(true);   // a meaningful moment (§3.3): the explanation card first (13 Dec)
  };
  const handlers: DetailHandlers = {
    onOpenClub: d.club_id && d.status !== "cancelled" ? () => router.push({ pathname: "/club/[id]", params: { id: d.club_id!, name: d.club_name ?? "", tab: "info" } }) : undefined,
  };
  const SCREEN_FEATURES = screen.features;
  if (SCREEN_FEATURES.report) handlers.onReport = () => setReporting(true);
  if (SCREEN_FEATURES.report && signedIn) handlers.onReportPhoto = (p) => setPhotoOf(p);
  if (SCREEN_FEATURES.writes) {
    const v = screen.sections.find((s) => s.kind === "actions");
    handlers.busy = (key) => key.startsWith("decide:") ? screen.actions.busy({ kind: "decide", profileId: key.slice(7), accept: true })
      : key === "join" || key === "ask" ? screen.actions.busy({ kind: "join" }) : false;
    handlers.onPrimary = async () => {
      if (v?.kind !== "actions" || !v.primary) return;
      if (v.primary.kind === "chat") { router.push({ pathname: "/chat/[id]", params: { id: d.match_id } }); return; }
      if (v.primary.kind === "join" || v.primary.kind === "ask") {
        if (!nameGate.check("join")) return;
        if (await confirmAll(v.joinConfirm, v.primary.label)) await run({ kind: "join" });
      }
    };
    handlers.onSecondary = async (s) => {
      if (s === "withdraw" && await confirm("Withdraw your request?", "The organiser will no longer see it.", "Withdraw")) await run({ kind: "leave" });
      if (s === "leave" && await confirm("Leave this game?", "Your place opens for someone else.", "Leave", true)) await run({ kind: "leave" });
      if (s === "manage") setManaging(true);
    };
    if (d.i_organize) {
      handlers.onDecide = (profileId, accept) => void run({ kind: "decide", profileId, accept });
      handlers.onRemove = async (profileId) => {
        if (await confirm("Remove this player?", "They are told, and they can't ask to join this game again.", "Remove", true)) await run({ kind: "remove", profileId });
      };
      handlers.onChoose = async (c) => {
        if (c === "link") setPicking(true);
        if (c === "without" && await confirm("Go ahead without a court booking?", `The game will show “${NO_COURT}”. Your players are told.`, "Go ahead")) await run({ kind: "resolveCourt", bookingId: null });
        if (c === "cancel" && await confirm("Cancel this game?", "Everyone in the game and everyone waiting is told.", "Cancel game", true)) await run({ kind: "status", status: "cancelled" });
      };
    }
  }

  return page(
    <SeenProvider value={seen.ctx}>
      {/* A+ (Paul, 13 Dec): Report is a flag button in the header as well as the full row at the end of the page */}
      {handlers.onReport ? <Stack.Screen options={{ headerRight: () => <ReportFlagButton label="Report this game" onPress={() => setReporting(true)} testID="report-game-flag" /> }} /> : null}
      <GameDetailView key={id} sections={screen.sections} me={me} pendingCount={d.i_organize ? d.pending ?? 0 : null} handlers={handlers} notice={notice} photos={photos.data}
                      refreshing={screen.refreshing} onRefresh={screen.onRefresh} />
      <PushExplainer when={justJoined} />
      {nameGate.sheet}
      {SCREEN_FEATURES.writes && d.i_organize ? (
        <ManageSheet visible={managing} actions={organiserActions(d)} onClose={() => setManaging(false)}
                     onPick={async (k) => {
                       setManaging(false);
                       if (k === "edit") { router.push({ pathname: "/games/edit", params: { id: d.match_id } }); return; }
                       if (k === "make_private" && await confirm("Make this game private?", "It leaves Find a game, and waiting requests are declined.", "Make private")) await run({ kind: "status", status: "closed" });
                       if (k === "reopen") await run({ kind: "status", status: "open" });
                       if (k === "cancel" && await confirm("Cancel this game?", "Everyone in the game and everyone waiting is told.", "Cancel game", true)) await run({ kind: "status", status: "cancelled" });
                     }} />
      ) : null}
      {SCREEN_FEATURES.report && !d.i_organize ? (
        <ReportSheet key={`report-game-${me}`} visible={reporting} what="game" onClose={() => setReporting(false)}
                     onSend={async (choice, n) => { const a = reportArgs(choice, n); return (await reportContent("game", d.match_id, a.reason, a.note))?.message ?? null; }} />
      ) : null}
      {SCREEN_FEATURES.report ? (
        // B3: a co-player's picture, from the players list. The existing player report (no new moderation path): the
        // server keeps a copy of that player's picture with every player report (0101).
        <ReportSheet key={`report-photo-${me}`} visible={!!photoOf} what={`${photoOf?.name ?? "this player"}'s photo`} reasons={[PHOTO_REPORT]} onClose={() => setPhotoOf(null)}
                     onSend={async (choice, n) => { const a = reportArgs(choice, n); return (await reportContent("player", photoOf!.profile_id, a.reason, a.note))?.message ?? null; }} />
      ) : null}
      {SCREEN_FEATURES.writes && d.i_organize ? (
        <BookingPicker visible={picking} sport={d.sport} onClose={() => setPicking(false)}
                       onPick={async (bookingId) => { setPicking(false); await run({ kind: "resolveCourt", bookingId }); }} />
      ) : null}
    </SeenProvider>,
  );
}

/** What the person is told after an action. "Done" needs no message: the refreshed game shows it. */
function report(o: ActionOutcome, gen: number) {
  if (o.kind === "refused") Alert.alert("Not done", o.failure.message);
  if (o.kind === "uncertain") Alert.alert("Couldn't confirm", "The connection dropped. Check the game before trying again.");
  if (o.kind === "signed-out") void recoverFromAuthFailure(gen);   // sign out here, then sign in over this game
}

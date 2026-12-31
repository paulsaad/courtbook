import { DISPLAY_LOCALE, tr, trParts } from "../../lib/i18n";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type HostInstance, type ScrollViewInstance } from "react-native";
import { usePullRefresh } from "../../lib/pullRefresh";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { hhmm } from "@shared/time";
import { Text } from "../../components/Text";
import { Chip } from "../../components/Chip";
import { DateStrip } from "../../components/DateStrip";
import { TimeTile } from "../../components/TimeTile";
import { Button } from "../../components/Button";
import { Freshness } from "../../components/Freshness";
import { wrappingTitle } from "../../components/HeaderTitle";
import { ClubGames } from "../../components/game/ClubGames";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { Segmented } from "../../components/Segmented";
import { ClubInfoView } from "../../components/ClubInfoView";
import { ClubCoachesLink } from "../../components/ClubCoachesLink";
import { ClubReport } from "../../components/ClubReport";
import { useClubInfo } from "../../lib/clubInfo";
import { animate } from "../../lib/motion";
import { PendingReservationBanner } from "../../components/PendingReservation";
import { clubsFromSlots, durationLabel, durationOptions, partOfDay, sameInstant, tilesFor } from "../../lib/courts";
import { BEIRUT, clubSlotsSearch, money, tilePriceLabel, useActiveHold, useClubDaySlots, useClubPayment, useQuote, useTilePrices } from "../../lib/queries";
import { deviceTimeZone, zoneNote } from "../../lib/timeLabels";
import { FEE_PAYMENTS_ON } from "../../lib/payments";
import { BOOKING_UNAVAILABLE, fetchQuote, matchesShown, priceChangeText, sameQuote, type Quote } from "../../lib/quote";
import { UNRESOLVED_UNKNOWN, blockedText, paymentBlock } from "../../lib/paymentState";
import { afterReserve, reservableInApp } from "../../lib/feePayment";
import { useSession } from "../../lib/session";
import { MESSAGES, useReservation, type Selection } from "../../lib/reservation";
import { joinParts, timeRange, unit } from "../../lib/panelText";
import { panelTerms } from "../../lib/bookingTerms";
import { facilityOf } from "../../lib/sportNames";
import { ONLINE_PAYMENT_UNAVAILABLE } from "../../lib/reserveButton";
import { reserveButton } from "../../lib/reserveButton";
import { useOnline } from "../../lib/online";
import { haptic } from "../../lib/haptics";
import { missingForBooking, useMyProfile } from "../../lib/myProfile";
import { bookingDays, dateLeftWindow, shortDate, useToday } from "../../lib/days";
import { color, font, radius, space, elevation } from "../../lib/theme";
import { useSportName } from "../../lib/sportNames";
import { APP_NAME } from "../../lib/brand";

/**
 * A club's availability, times first (approved design 3). Every free/not-free state comes from
 * club_day_slots; every price shown comes from quote_price for that exact court, start and
 * duration. Reserving goes through the database (book_at_desk with a retry token) — the app only
 * asks. Clubs that take payment in the app wait for the retry-safe hold (G2, migration 0065).
 */
/** clubs.single() found no row: the id is not a published club this player can see (PostgREST PGRST116). */
function clubMissing(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "PGRST116";
}

export default function Club() {
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const p = useLocalSearchParams<{ id: string; name?: string; date?: string; sport?: string; at?: string; tab?: string }>();
  const { height: windowHeight, fontScale } = useWindowDimensions();
  // F5: above this text scale the price goes under the booking details instead of beside them.
  const stackSummary = fontScale > SUMMARY_BESIDE_PRICE_MAX_SCALE;
  const info = useClubInfo(p.id ?? null);
  // The club's whole booking window (today plus booking_window_days); 14 days ahead until its details are read.
  const windowDays = info.data?.club?.booking_window_days ?? 14;   // club can be null (unknown or hidden club)
  const today = useToday(BEIRUT);
  const days = useMemo(() => bookingDays(BEIRUT, windowDays + 1), [windowDays, today]);
  const [date, setDate] = useState(p.date ?? days[0].key);
  const sport = p.sport ?? null;
  const scope = clubSlotsSearch(info);
  const q = useClubDaySlots(p.id ?? "", date, sport, info);
  const pullInfo = usePullRefresh(() => info.refetch());   // spinners for a pull only (lib/pullRefresh.ts)
  const pullTimes = usePullRefresh(() => q.refetch());
  const club = useMemo(() => clubsFromSlots(q.data ?? []).find((c) => c.id === p.id), [q.data, p.id]);
  // Book | Info | Games. The club's details are read on their own, so they show even on a day with nothing free.
  const [tab, setTab] = useState<"book" | "info" | "games">(p.tab === "info" ? "info" : p.tab === "games" ? "games" : "book");
  const infoClub = info.data?.club;
  const durations = club ? durationOptions(club) : [];
  const [minutes, setMinutes] = useState<number | null>(null);
  // Default length: 1 h where the club allows it (Paul, 26 Nov), else its shortest. Arriving from a time on the Courts
  // list (listed because it is free for the club's minimum), 1 h only if that start is really free for 1 h; otherwise
  // the minimum, so the chosen time is never dropped.
  const fromCourts = useMemo(
    () => (p.at && club ? arrivalMinutes(durations, tilesFor(q.data ?? [], club.id, 60), p.at) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.at, club, q.data, durations.join(",")],
  );
  const dur = minutes && durations.includes(minutes) ? minutes : p.at ? fromCourts : defaultMinutes(durations);
  const tiles = useMemo(() => (club && dur ? tilesFor(q.data ?? [], club.id, dur) : []), [q.data, club, dur]);

  const [start, setStart] = useState<string | null>(p.at ?? null);
  const [courtId, setCourtId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tile = tiles.find((t) => sameInstant(t.start, start));
  const freeCourts = tile?.freeCourts ?? [];
  // The court on screen is only ever the one in courtId: never derived from "the first free court" at render time, so
  // a refresh can't change it unseen. When a time is set (tapped, or arriving from Courts) the first free court is
  // written into courtId as a real selection (below); from then on it is protected exactly like one the player tapped:
  // if it stops being free, the choice is cleared and they are told (A17 acceptance and review of #186, 2 Dec).
  const court = courtId ? freeCourts.find((c) => c.id === courtId) ?? null : null;
  const picked = useRef<{ id: string; name: string } | null>(null);

  const session = useSession();
  const online = useOnline();
  const myDetails = useMyProfile(session.status === "signed-in" ? session.session.user.id : null);
  // The selection to reserve on return from "Before you book", and the account it was chosen by: it is reserved on return
  // only for that same account (WP4, 3 Dec: a session that ended there and another account signing in must not book it).
  const resumeKey = useRef<{ key: string; userId: string } | null>(null);
  const meNow = session.status === "signed-in" ? session.session.user.id : null;
  const latestUser = useRef(meNow);
  latestUser.current = meNow;
  const reserveDisabled = useRef(true);   // the Reserve button's state as of the latest render (set below)
  const [detailsProblem, setDetailsProblem] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const clubPay = useClubPayment(club?.id ?? null);
  const mode = { data: clubPay.data?.mode, isPending: clubPay.isPending, isSuccess: clubPay.isSuccess };
  const activeHold = useActiveHold(session.status === "signed-in");
  // the price shown when Reserve was tapped: the booking screen compares it with the booking's own price (§1, 7 Dec)
  const seenPrice = useRef<number | null>(null);
  const res = useReservation({
    clubId: p.id ?? null,
    onReserved: (bookingId, status) => {
      void queryClient.invalidateQueries({ queryKey: ["my-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["day-slots"] });
      void queryClient.invalidateQueries({ queryKey: ["active-hold"] });
      // M12.4: only a confirmed booking shows "Court booked"; a held court goes to its payment screen
      const next = afterReserve(status);
      if (next === "booking-new") haptic.success();
      if (next === "pay") router.replace({ pathname: "/pay/[id]", params: { id: bookingId } });
      else if (next === "booking-unverified") router.replace({ pathname: "/booking/[id]", params: { id: bookingId, unverified: "1" } });
      else {
        const seen = seenPrice.current != null ? { seen: String(seenPrice.current) } : {};
        router.replace({ pathname: "/booking/[id]", params: next === "booking-new" ? { id: bookingId, new: "1", ...seen } : { id: bookingId } });
      }
    },
  });
  // While a reservation is in flight or unconfirmed, nothing the player sent can change.
  const locked = res.locked;
  // A selected date that has left the window (the day passed while the app was open or in the background, a link's
  // old date, or the club shortened its window) goes back to today; never while a reservation is out. The server
  // refuses such a booking anyway (slot_in_past / beyond_booking_window); this keeps the screen from offering it.
  const windowKnown = info.data?.club?.booking_window_days != null;
  useEffect(() => {
    if (locked || !dateLeftWindow(date, days, windowKnown)) return;
    setDate(days[0].key); setStart(null); setCourtId(null);
  }, [days, date, locked, windowKnown]);

  // A selection that is no longer free after a refresh is dropped, and the player is told — but
  // never while a reservation is out: the slot may have gone to this very player.
  useEffect(() => {
    if (locked || !start || !q.isSuccess || !club) return;
    if (!tile || tile.freeCourts.length === 0) {
      setStart(null);
      setCourtId(null);
      setNotice(`${hhmm(start, club.timezone)} is no longer free for ${durationLabel(dur ?? 0)}. Pick another time.`);
    }
  }, [locked, tile, start, q.isSuccess, club, dur]);

  // A time is set and no court is chosen yet: the first free court becomes the selection, by name, before paint.
  useLayoutEffect(() => {
    if (locked || courtId || !tile || tile.freeCourts.length === 0) return;
    const first = tile.freeCourts[0];
    picked.current = { id: first.id, name: first.name };
    setCourtId(first.id);
  }, [locked, courtId, tile]);

  // The selected court went (someone booked it, or it isn't free for the new length): clear the time and court, and
  // say which court went. Automatic or tapped, it is never replaced by another court without the player choosing it.
  useEffect(() => {
    if (locked || !courtId || !tile || !club) return;
    if (!tile.freeCourts.some((c) => c.id === courtId)) {
      const name = picked.current?.id === courtId ? picked.current.name : "The court you chose";
      setCourtId(null);
      setStart(null);
      setNotice(`${name} is no longer free at ${hhmm(tile.start, club.timezone)} for ${durationLabel(dur ?? 0)}. Pick a time and court again.`);
    }
  }, [locked, courtId, tile, club, dur]);

  const prices = useTilePrices(club?.id ?? null, dur, tiles);
  const quote = useQuote(court?.id ?? null, tile ? tile.start : null, dur);
  const livePrice = (tile && court && prices.data?.get(tile.start)?.get(court.id)?.price) ?? (quote.isSuccess ? quote.data : null);
  const selKey = tile && court && dur ? `${court.id}|${tile.start}|${dur}` : "";
  useEffect(() => { res.clearProblem(); setDetailsProblem(null); }, [selKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the panel shows: the frozen selection while one is out, otherwise the live one.
  // Main M7a (27 Dec): opened without a sport at a club with several, the summary shows the chosen court's own sport
  // (club_day_slots court_sport); a one-sport club keeps the line short
  const summarySport = sport ?? ((club?.sports.length ?? 0) > 1 ? court?.sport ?? null : null);
  const shown =
    res.pending ??
    (tile && court && dur && club
      ? { date, start: tile.start, minutes: dur, courtId: court.id, courtName: court.name, price: livePrice ?? null }
      : null);

  // 20 Dec (REVIEW-094 D9): a refusal such as slot_taken means the free times on screen are out of date. Re-read them
  // at once, so the taken time disappears (the selection effect above then says it is no longer free) instead of
  // staying tappable until the next pull or refresh.
  useEffect(() => {
    if (res.refused) void queryClient.invalidateQueries({ queryKey: ["day-slots"] });
  }, [res.refused, queryClient]);

  const scroller = useRef<ScrollViewInstance | null>(null);
  // F6: the panel's details scroll at the largest text. A message about the reservation (offline,
  // not confirmed yet, refused…) is the last item; bring it into view whenever it appears or changes.
  const details = useRef<ScrollViewInstance | null>(null);
  useEffect(() => {
    if (!res.problem) return;
    const id = requestAnimationFrame(() => details.current?.scrollToEnd({ animated: animate() }));
    return () => cancelAnimationFrame(id);
  }, [res.problem]);
  const content = useRef<HostInstance | null>(null);
  const cells = useRef(new Map<string, HostInstance | null>());
  const groupY = useRef<Record<string, number>>({});
  const scrollY = useRef(0);
  const viewport = useRef(0);

  // The panel sits below the list (not over it), so the list ends where the panel begins. When the
  // panel appears or grows, the list gets shorter; this keeps the chosen time in view.
  const reveal = useCallback(() => {
    const cell = tile ? cells.current.get(tile.start) : null;
    if (!cell || !content.current) return;
    cell.measureLayout(content.current, (_x: number, y: number, _w: number, h: number) => {
      const margin = 12;
      if (y + h + margin > scrollY.current + viewport.current) {
        scroller.current?.scrollTo({ y: y + h + margin - viewport.current, animated: animate() });
      } else if (y - margin < scrollY.current) {
        scroller.current?.scrollTo({ y: Math.max(0, y - margin), animated: animate() });
      }
    }, () => {});
  }, [tile]);
  useEffect(() => {
    const id = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(id);
  }, [tile?.start, reveal]);

  const name = club?.name ?? infoClub?.name ?? p.name ?? "Club";
  const town = club?.town ?? infoClub?.town?.name_en ?? null;
  const cutoff = club?.cancelCutoffHours ?? infoClub?.cancel_cutoff_hours ?? null;
  const isDemo = club?.isDemo ?? infoClub?.is_demo ?? false;

  /** The selection on screen now, as the reservation sends it; null when nothing complete is selected. */
  function selection() {
    if (!tile || !court || !dur || !club || locked || res.blockedBy) return null;
    return {
      key: selKey, mode: mode.data ?? "", clubId: club.id, clubName: club.name, timezone: club.timezone,
      courtId: court.id, courtName: court.name, date, start: tile.start, minutes: dur, price: livePrice ?? null,
      // P0: the online fee shown with it (fee_online); the database checks both inside the reservation
      fee: feeClub ? fee : null,
    };
  }
  function submitNow(forUser: string) {
    const sel = selection();
    // M12.4: never while a held court waits for its fee (read from the latest render: the focus effect below is memoised
    // and would otherwise see the button as it was when the player left); #197: reserved for the account that chose it.
    if (sel && !reserveDisabled.current) void submitChecked(sel, forUser);
  }
  // The selection as of the latest render, so a check that finishes later can see whether the player changed it.
  const latestKey = useRef(selKey);
  latestKey.current = selKey;
  const checking = useRef(false);

  /**
   * Every reservation from this screen goes through here (Reserve, the return from "Before you book", accepting a new
   * price).
   * P0 payment uncertainty: no new hold at a club that takes money in the app while another payment of this player is
   * still being processed or its outcome is unknown (the server's own answer, my_payment_state; fail closed).
   * P0 price acceptance: the authoritative quote (booking_quote) is read fresh at the tap. If it says anything other
   * than what the player was shown (court price, fee, payment model), nothing is sent: the full new breakdown is shown
   * and only an explicit "Accept" sends it. The accepted quote then goes to reserve_quoted unchanged, which checks it
   * again inside the reservation transaction.
   */
  async function submitChecked(sel: Selection, who: string) {
    checking.current = true;
    try {
      // pay-at-club and a $0 fee take no money in the app: never refused (0132 rule P); the server checks again anyway
      if (mode.data && mode.data !== "at_desk" && sel.fee !== 0) {
        const other = await paymentBlock(who);
        if (latestUser.current !== who) return;
        if (other.kind === "unknown") { setDetailsProblem(UNRESOLVED_UNKNOWN); return; }
        if (other.kind === "blocked") {
          const bookingId = other.bookingId;
          const t = blockedText(other.state, other.holdEnded);
          Alert.alert(t.title, t.body, [
            { text: "Not now", style: "cancel" },
            ...(bookingId ? [{ text: "Check that payment", onPress: () => router.push({ pathname: "/pay/[id]", params: { id: bookingId } }) }] : []),
          ]);
          return;
        }
      }
      const start = new Date(sel.start);
      const q = await fetchQuote(sel.courtId, start, new Date(start.getTime() + sel.minutes * 60_000));
      if (latestUser.current !== who) return;
      if (q.kind === "unavailable") { setDetailsProblem(BOOKING_UNAVAILABLE); return; }
      if (q.kind === "failed") { setDetailsProblem(q.failure.kind === "network" ? q.failure.message : "Couldn't get the price just now. Nothing was booked. Try again."); return; }
      const accepted = sel.quote ? sameQuote(sel.quote, q.quote) : matchesShown(q.quote, { price: sel.price, fee: sel.fee ?? 0, mode: sel.mode || null });
      if (!accepted) { askPrice({ ...sel, quote: sel.quote ?? null }, q.quote, who); return; }
      seenPrice.current = q.quote.court_price;
      void res.submit({ ...sel, price: q.quote.court_price, quote: q.quote }, who);
    } finally { checking.current = false; }
  }

  /** The full new breakdown; nothing is sent unless the player accepts this exact quote. */
  function askPrice(sel: Selection, now: Quote, who: string) {
    const before = sel.quote ?? { court_price: sel.price, platform_fee: sel.fee ?? 0, payment_mode: sel.mode || null };
    const t = priceChangeText(before, now, sel.minutes);
    Alert.alert(t.title, t.message, [
      { text: "Not now", style: "cancel" },
      { text: t.accept, onPress: () => {
        if (latestUser.current !== who) return;
        // accepting is choosing this exact quote; submitChecked reads it again and sends only if it is still the same
        void submitChecked({ ...sel, price: now.court_price, fee: now.platform_fee, mode: now.payment_mode, quote: now }, who);
      } },
    ], { cancelable: true });
  }

  async function onReserve() {
    // Frozen at the tap: only this exact selection may be booked, whatever happens while the details are read.
    const sel = selection();
    if (!sel || checking.current || reserveBtn.disabled) return;
    if (session.status !== "signed-in") {
      router.push({ pathname: "/sign-in" });
      return;
    }
    const who = session.session.user.id;
    // The first court booking needs a name and a contact phone (Paul, 26 Nov). Only what is missing is asked, once;
    // the details screen comes back here and this same selection is reserved (see the focus effect below).
    setDetailsProblem(null);
    let prof = myDetails.data;
    if (!prof) {
      checking.current = true;
      try { prof = (await myDetails.refetch()).data; } finally { checking.current = false; }
      // The player picked another time, court or length while the details were read: book nothing. The new
      // selection is on screen with its own Reserve. Likewise if another account is signed in by then.
      if (latestKey.current !== sel.key || latestUser.current !== who) return;
    }
    if (!prof) { setDetailsProblem("Couldn't check your details. Check your connection and try again."); return; }
    if (missingForBooking(prof).length > 0) {
      resumeKey.current = { key: sel.key, userId: who };
      router.push({ pathname: "/my-details", params: { for: "booking" } });
      return;
    }
    if (latestUser.current !== who) return; // another account by now: nothing is reserved
    void submitChecked(sel, who);
  }
  // Back from "Before you book": details saved → reserve the very selection the player chose (only if it is unchanged
  // and still on screen); closed without saving → nothing happens, and Reserve asks again next time.
  useFocusEffect(useCallback(() => {
    const resume = resumeKey.current;
    if (!resume) return;
    resumeKey.current = null;
    if (resume.userId !== meNow) return;   // signed out or another account: nothing is reserved; Reserve asks again
    if (resume.key === selKey && myDetails.data && missingForBooking(myDetails.data).length === 0) submitNow(resume.userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey, myDetails.data, meNow]));

  // P0 price acceptance: the database refused because the price changed; nothing was booked. Ask once per new quote.
  const askedPrice = useRef<string | null>(null);
  useEffect(() => {
    const pc = res.priceChange;
    if (!pc) { askedPrice.current = null; return; }
    const k = `${pc.sel.key}|${JSON.stringify(pc.now)}`;
    if (askedPrice.current === k) return;
    askedPrice.current = k;
    res.clearPriceChange();
    const who = latestUser.current;
    if (who) askPrice(pc.sel, pc.now, who);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res.priceChange]);

  const atDesk = mode.data === "at_desk";
  // M12.4 fee_online (this build pays in the app): a $0 fee confirms at once like the desk; a fee needs payment.
  const feeClub = mode.data === "fee_online" && reservableInApp(mode.data, FEE_PAYMENTS_ON) && clubPay.data?.fee != null;
  const fee = feeClub ? clubPay.data!.fee! : 0;
  const held = !!activeHold.data && res.phase === "idle";
  const reserveBtn = reserveButton({
    phase: res.phase, signedIn: session.status === "signed-in", online, blocked: !!res.blockedBy || res.damaged,
    modePending: mode.isPending, atDesk: atDesk || (feeClub && fee === 0), feeOnline: feeClub && fee > 0, held,
    priceKnown: shown !== null && shown.price !== null, // the panel renders only when shown exists
  });
  reserveDisabled.current = reserveBtn.disabled;
  const groups = groupTiles(tiles, club?.timezone ?? BEIRUT);
  const tz = club?.timezone ?? res.pending?.timezone ?? BEIRUT;
  // Main M7 (26-27 Dec): the whole agreement before Reserve (club, fee line, total, deadline as a date, refund rule)
  const terms = shown ? panelTerms({
    price: shown.price, fee, feeClub, atDesk, cutoffHours: cutoff, start: shown.start, timezone: tz,
    holdMinutes: clubPay.data?.holdMinutes, now: Date.now(),
    facility: facilityOf(summarySport ?? court?.sport ?? ""),
  }) : null;
  const zone = zoneNote(tz, deviceTimeZone(), Date.now());

  return (
    <View style={styles.page}>
      <Stack.Screen options={wrappingTitle(name)} />
      <View style={styles.tabs}>
        <Segmented
          options={[{ key: "book", label: "Book" }, { key: "info", label: "Info" }, { key: "games", label: "Games" }]}
          value={tab}
          onChange={(k) => { if (!locked) setTab(k); }}
        />
      </View>
      {tab === "games" ? (
        <ClubGames clubId={p.id} signedIn={session.status === "signed-in"} bottom={0} />
      ) : tab === "info" ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: space.xxxl }}
          refreshControl={<RefreshControl {...pullInfo} tintColor={color.cedar} />}
        >
          <ClubInfoView query={info} onBook={() => setTab("book")} />
          <ClubCoachesLink clubId={p.id} signedIn={session.status === "signed-in"} />
          {p.id && info.data ? <ClubReport clubId={p.id} clubName={info.data.club.name} /> : null}
        </ScrollView>
      ) : (
      <ScrollView
        ref={scroller}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: space.xxl }}
        scrollEventThrottle={32}
        onScroll={(e) => { scrollY.current = e.nativeEvent.contentOffset.y; }}
        onLayout={(e) => { viewport.current = e.nativeEvent.layout.height; reveal(); }}
        refreshControl={<RefreshControl {...pullTimes} tintColor={color.cedar} />}
      >
        <View ref={content} collapsable={false}>
        {res.blockedBy && <PendingReservationBanner style={{ marginHorizontal: 16, marginTop: 12 }} />}
        <View style={styles.head}>
          {(town || cutoff !== null) && (
            <Text variant="secondary">
              {[town, sport ? sportLabel(sport) : null, cutoff !== null ? (feeClub && fee > 0 ? `Court free to cancel up to ${cutoff} h before` : `Free cancellation up to ${cutoff} h before`) : null].filter(Boolean).join(" · ")}
            </Text>
          )}
          {isDemo && <Text style={styles.demo}>Demo club, not a real venue</Text>}
          {zone && <Text variant="caption" testID="zone-note">{zone}</Text>}
        </View>
        <View style={styles.pickers}>
          <DateStrip days={days} selected={date} disabled={locked} more windowNote={`Book up to ${windowDays} days ahead`} onSelect={(d) => { if (locked) return; setDate(d); setStart(null); setCourtId(null); setNotice(null); }} />
          {durations.length > 0 && (
            <View style={styles.durRow}>
              <Text variant="secondary">Play for</Text>
              {durations.map((m) => (
                <Chip key={m} label={durationLabel(m)} selected={m === dur} disabled={locked} onPress={() => { if (locked) return; setMinutes(m); setNotice(null); }} />
              ))}
            </View>
          )}
        </View>

        <View style={styles.status}>
          <Freshness lastSuccessAt={q.dataUpdatedAt} fetching={q.isFetching || (!q.isFetched && !scope.ready && info.isFetching)} failedSinceSuccess={q.isError && q.dataUpdatedAt > 0} />
          {notice && <Text style={styles.notice} accessibilityRole="alert">{notice}</Text>}
        </View>
        {groups.length > 1 && tiles.length > 12 && (
          <View style={styles.jumpRow}>
            {groups.map((g) => (
              <Chip key={g.label} label={g.label} onPress={() => scroller.current?.scrollTo({ y: Math.max(0, (groupY.current[g.label] ?? 0) - 8), animated: animate() })} />
            ))}
          </View>
        )}

        {/* the slots read waits for the club's Info (club_slots, 0129): while it is waiting (idle), the Info's state decides */}
        {q.isPending && (q.fetchStatus === "paused" || (q.fetchStatus === "idle" && info.isPending && info.fetchStatus === "paused")) ? (
          // Offline before the first answer: React Query pauses the read and resumes it on reconnect (as #142).
          <Empty title="You're offline" body="Connect to the internet to see free times." />
        ) : q.isPending && (q.fetchStatus !== "idle" || info.isPending) ? (
          <Loading label="Loading times" />
        ) : q.isError && !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !club && info.isPending && info.fetchStatus === "paused" ? (
          // no times for this club that day, and the club itself can't be read offline: don't claim "nothing free"
          <Empty title="You're offline" body="Connect to the internet to see this club." />
        ) : !club && info.isPending ? (
          // the day has no times for this club yet: wait for the club itself before saying "nothing free"
          <Loading label="Loading the club" />
        ) : !club && clubMissing(info.error) ? (
          // a link to a club that is not (or no longer) on CourtBook: not "nothing free" (player QA, 26 Nov)
          <Empty title="Club not available" body={`This club isn't on ${APP_NAME} right now.`} action="Find a court" onAction={() => router.navigate("/courts")} />
        ) : !club && info.isError && !info.data ? (
          // no times for this club that day and the club itself couldn't be read: not "nothing free" (#145 review);
          // a club that does not exist (PGRST116) is "Club not available", above
          <ErrorState error={info.error} onRetry={() => void info.refetch()} />
        ) : !club || tiles.every((t) => t.freeCourts.length === 0) ? (
          <Empty title="Nothing free on this day" body="Try another day, or a shorter time." />
        ) : (
          groups.map((g) => (
            <View key={g.label} style={styles.group} onLayout={(e) => { groupY.current[g.label] = e.nativeEvent.layout.y; }}>
              <Text variant="heading" style={styles.groupTitle}>{g.label}</Text>
              <View style={styles.grid}>
                {g.tiles.map((t) => (
                  <View key={t.start} style={styles.cell} collapsable={false} ref={(v) => { cells.current.set(t.start, v); }}>
                    <TimeTile
                      time={hhmm(t.start, club.timezone)}
                      price={tilePriceLabel(prices.data?.get(t.start))}
                      freeCourts={t.freeCourts.length}
                      selected={sameInstant(t.start, start)}
                      disabled={locked}
                      onPress={() => { if (locked) return; setStart(t.start); setCourtId(null); setNotice(null); }}
                    />
                  </View>
                ))}
              </View>
            </View>
          ))
        )}
        </View>
      </ScrollView>
      )}

      {tab === "book" && shown && (club || res.pending) && (
        // F6: the panel never takes more than PANEL_MAX_SHARE of the screen. At the largest text the
        // details scroll inside it, and Reserve stays pinned below them, above the safe area.
        <View testID="booking-panel" style={[styles.panel, { paddingBottom: 14, maxHeight: Math.round(windowHeight * PANEL_MAX_SHARE) }]}>
          <ScrollView ref={details} testID="booking-details" style={styles.details} contentContainerStyle={styles.detailsContent} persistentScrollbar>
            {/* Every free court is visible at once (they wrap): none is cut off at an edge, and the chosen one is always
                in view (A17 acceptance, 2 Dec: a one-line horizontal scroll clipped names and hid the selection). */}
            <View style={styles.courtBlock}>
              <Text variant="label" nativeID="court-label">Court</Text>
              <View style={styles.courtChips} accessibilityRole="radiogroup" accessibilityLabelledBy="court-label" testID="court-choices">
                {locked ? (
                  <Chip label={shown.courtName} selected disabled role="radio" onPress={() => {}} />
                ) : (
                  freeCourts.map((c) => (
                    <Chip key={c.id} testID={`court-${c.id}`} role="radio" label={courtLabel(c, tile ? prices.data?.get(tile.start) : undefined)} selected={c.id === shown.courtId}
                      onPress={() => { picked.current = { id: c.id, name: c.name }; setCourtId(c.id); }} />
                  ))
                )}
              </View>
            </View>
            {!locked && freeCourts.length === 1 && <Text variant="caption">The only court free at this time.</Text>}
            <View testID="booking-summary" style={stackSummary ? styles.summaryStacked : styles.summaryRow}>
              <View style={{ flexShrink: 1 }}>
                <Text variant="secondary" testID="summary-club" numberOfLines={2} rtlBase>{name}</Text>
                <Text variant="strong" testID="summary-when" rtlBase>{unit(shortDate(shown.date))}{"\u00A0· "}{timeRange(hhmm(shown.start, tz), hhmm(new Date(Date.parse(shown.start) + shown.minutes * 60_000), tz))}</Text>
                <Text variant="secondary" testID="summary-court" rtlBase>{joinParts([summarySport ? sportLabel(summarySport) : null, shown.courtName, durationLabel(shown.minutes)].filter((x): x is string => !!x))}</Text>
              </View>
              <View style={{ alignItems: stackSummary ? "flex-start" : "flex-end" }}>
                {terms ? (
                  terms.total !== null ? (
                    <>
                      <Text style={styles.total} testID="summary-total" accessibilityLabel={`Total ${terms.total} dollars`}>{money(terms.total)}</Text>
                      <Text variant="caption">total</Text>
                    </>
                  ) : shown.price !== null ? (
                    // paid at the club, a quoted 0 is a price the club has not set: never "$0" (website #235, Aux #199)
                    <>
                      {/* words, not an amount: drawn at body size so the date and court keep their width */}
                      <Text variant="strong" testID="price-set-by-club">Set by the club</Text>
                      <Text variant="caption">pay at the club</Text>
                    </>
                  ) : quote.isError ? (
                    <Text variant="caption" style={{ color: color.danger }}>Price unavailable</Text>
                  ) : (
                    <Text variant="caption">Getting price…</Text>
                  )
                ) : (
                  <>
                    {shown.price !== null ? (
                      <Text style={styles.total} accessibilityLabel={`Court price ${shown.price} dollars`}>{money(shown.price)}</Text>
                    ) : quote.isError ? (
                      <Text variant="caption" style={{ color: color.danger }}>Price unavailable</Text>
                    ) : (
                      <Text variant="caption">Getting price…</Text>
                    )}
                    <Text variant="caption">court price</Text>
                  </>
                )}
              </View>
            </View>
            {res.damaged ? <DamagedCheck res={res} /> : res.problem ? (
              <Text style={res.phase === "idle" && !res.blockedBy ? styles.problem : styles.pending} accessibilityRole="alert" accessibilityLiveRegion="polite">{res.problem}</Text>
            ) : held && session.status === "signed-in" ? (
              <View style={{ gap: 8 }}>
                <Text variant="caption">You have a court on hold waiting for its booking fee. Pay or release it before reserving another.</Text>
                <Button label="Go to held booking" variant="secondary" onPress={() => router.push({ pathname: "/pay/[id]", params: { id: activeHold.data!.booking_id } })} />
              </View>
            ) : detailsProblem ? (
              <Text style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="details-problem">{detailsProblem}</Text>
            ) : terms ? (
              // Main M7: what is paid where, the deadline as a date, and the refund rule, in every mode this build books in
              <View style={{ gap: 4 }} testID="booking-terms">
                {shown.price !== null && <Text variant="caption" testID="terms-price" rtlBase>{trParts(terms.parts)}</Text>}
                {terms.deadline && <Text variant="caption" testID="terms-deadline" rtlBase>{terms.deadline}</Text>}
                {terms.late && <Text variant="caption" testID="terms-late" rtlBase>{terms.late}</Text>}
                <Text variant="caption" testID={atDesk || fee === 0 ? "pay-at-club-note" : "terms-refund"}>{terms.refund.map((x) => tr(x)).join(" ")}</Text>
              </View>
            ) : mode.isSuccess ? (
              <Text variant="caption" testID="online-payment-unavailable">{ONLINE_PAYMENT_UNAVAILABLE}</Text>
            ) : null}
          </ScrollView>
          <Button
            testID="reserve-button"
            label={reserveBtn.label}
            busy={res.phase === "sending" || res.phase === "checking"}
            disabled={reserveBtn.disabled}
            onPress={res.phase === "uncertain" ? () => void res.check() : () => void onReserve()}
          />
        </View>
      )}
    </View>
  );
}

/**
 * Review 10 Dec: an earlier attempt's record can't be read, so before reserving again the player's bookings are read
 * fresh from MatchSlot (after a wait for any late commit) and shown; only then can the player confirm. Offline, a
 * failed read or a cached list unlock nothing.
 */
export function DamagedCheck({ res }: { res: ReturnType<typeof useReservation> }) {
  const [say, setSay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const review = res.damagedReview;
  const check = async () => {
    setBusy(true); setSay(null);
    try {
      const r = await res.reviewDamaged();
      setSay(r === "wait" ? MESSAGES.damagedWait : r === "offline" ? MESSAGES.damagedOffline : r === "failed" ? MESSAGES.damagedFailed : null);
    } finally { setBusy(false); }
  };
  const confirm = async () => {
    setBusy(true);
    try { if (!(await res.acknowledgeDamaged())) setSay("Please check your bookings again first."); } finally { setBusy(false); }
  };
  const upcoming = (review?.rows ?? []).filter((b) => b.status !== "cancelled" && Date.parse(b.end_at ?? b.start_at) > Date.now());
  return (
    <View style={{ gap: 8 }} testID="reservation-damaged">
      <Text style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite">{res.problem}</Text>
      {say ? <Text variant="caption" accessibilityRole="alert">{say}</Text> : null}
      {review ? (
        <View style={{ gap: 4 }} testID="reservation-damaged-review">
          <Text variant="caption">{upcoming.length === 0 ? "MatchSlot shows no upcoming booking for you." : `MatchSlot shows ${upcoming.length} upcoming booking${upcoming.length === 1 ? "" : "s"}:`}</Text>
          {/* every upcoming booking is listed (none hidden) before the player can confirm they reviewed them */}
          {[...upcoming].sort((a, b) => a.start_at.localeCompare(b.start_at)).map((b) => (
            <Text key={b.id} variant="caption" testID="reservation-damaged-row">{b.club_name} · {new Date(b.start_at).toLocaleString(DISPLAY_LOCALE, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}</Text>
          ))}
          <Button label="I've reviewed my bookings" variant="secondary" busy={busy} onPress={() => void confirm()} testID="reservation-damaged-ack" />
        </View>
      ) : <Button label="Check my bookings" variant="secondary" busy={busy} onPress={() => void check()} testID="reservation-damaged-check" />}
    </View>
  );
}

/** The length a new selection starts with: 1 h where the club's rules allow it, otherwise its shortest. */
export function defaultMinutes(durations: number[]): number | null {
  return durations.includes(60) ? 60 : durations[0] ?? null;
}

/**
 * Arriving from a time on the Courts list: 1 h when the club allows it and that start is free for 1 h on some court,
 * otherwise the club's shortest (the length the Courts list used to list the time).
 */
export function arrivalMinutes(durations: number[], tilesAt60: { start: string; freeCourts: unknown[] }[], at: string): number | null {
  if (durations.includes(60) && tilesAt60.some((t) => sameInstant(t.start, at) && t.freeCourts.length > 0)) return 60;
  return durations[0] ?? null;
}

/** F6: the most of the screen the booking panel may take; beyond it its details scroll. */
export const PANEL_MAX_SHARE = 0.55;
/** F5: largest text scale at which the price still sits beside the booking details on a 360 dp phone. */
export const SUMMARY_BESIDE_PRICE_MAX_SCALE = 1.3;

function courtLabel(c: { id: string; name: string }, prices: Map<string, { price: number | null }> | undefined) {
  const known = prices ? [...prices.values()].map((p) => p.price).filter((p): p is number => p !== null && p > 0) : [];
  const mine = prices?.get(c.id)?.price;
  return known.length > 1 && new Set(known).size > 1 && mine != null && mine > 0 ? `${c.name} · ${money(mine)}` : c.name;
}

function groupTiles<T extends { start: string }>(tiles: T[], tz: string) {
  const out: { label: string; tiles: T[] }[] = [];
  for (const t of tiles) {
    const label = partOfDay(Number(hhmm(t.start, tz).slice(0, 2)));
    const g = out[out.length - 1];
    if (g && g.label === label) g.tiles.push(t);
    else out.push({ label, tiles: [t] });
  }
  return out;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  tabs: { backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 },
  head: { backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 0, paddingBottom: 8, gap: 2 },
  demo: { fontFamily: font.semibold, fontSize: 13, color: color.warnInk },
  pickers: { backgroundColor: color.card, borderBottomWidth: 1, borderBottomColor: color.line, paddingBottom: space.md, gap: space.md },
  durRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, flexWrap: "wrap" },
  status: { paddingHorizontal: 20, paddingTop: space.md, gap: 6 },
  notice: { fontFamily: font.semibold, fontSize: 15, color: color.warnInk },
  group: { paddingHorizontal: 20, paddingTop: space.lg },
  groupTitle: { marginBottom: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  // Three columns: 3 × 31.5% + two 8 pt gaps fit a 335 pt row (iPhone SE). At 31.8% they did not,
  // and the SE showed two columns with an empty third.
  cell: { width: "31.5%" },
  panel: { backgroundColor: color.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderTopWidth: 1, borderColor: color.line, paddingHorizontal: 20, paddingTop: 14, gap: 10, ...elevation.card },
  courtBlock: { gap: 6 },
  courtChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 12 },
  summaryStacked: { gap: 6 },
  details: { flexGrow: 0, flexShrink: 1 },
  detailsContent: { gap: 10 },
  total: { fontFamily: font.score, fontSize: 30, lineHeight: 32, color: color.ink },
  problem: { fontFamily: font.semibold, fontSize: 15, color: color.danger },
  pending: { fontFamily: font.semibold, fontSize: 15, color: color.warnInk },
  jumpRow: { flexDirection: "row", gap: 8, paddingHorizontal: 20, paddingTop: space.md },
});

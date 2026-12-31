import { caps, tr } from "../../lib/i18n";
import { Alert, Linking, ScrollView, StyleSheet, View } from "react-native";
import { useMinuteTick } from "../../lib/days";
import { BeforeStart } from "../../components/BeforeStart";
import { ERRORS } from "../../shared/types";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useScreenNotices } from "../../lib/activity";
import { SeenProvider, SeenRegion, useSeenScreen } from "../../lib/seenScreen";
import { bookingRegion } from "../../lib/seenMap";
import { PushExplainer } from "../../components/PushExplainer";
import { useEffect, useMemo, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { hhmm } from "@shared/time";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { RescheduleProposal } from "../../components/RescheduleProposal";
import { Ticket, TicketPill, TicketRow } from "../../components/Ticket";
import { ClubLogo } from "../../components/ClubLogo";
import { useClubLogos } from "../../lib/clubInfo";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { isNotOwner, NotYourBooking } from "../../components/NotYourBooking";
import { useSession } from "../../lib/session";
import { cancellation, refundRows, useBooking, useBookingMoney, usePayment } from "../../lib/bookings";
import { directionsUrl } from "@shared/places";
import { money } from "../../lib/queries";
import { paymentRow, type PaymentRead } from "../../lib/paymentStatus";
import { durationLabel } from "../../lib/courts";

import { useCancellation } from "../../lib/cancel";
import { ClubContactAction } from "../../components/ClubContactAction";
import { GAME_WRITES_AVAILABLE } from "../../lib/gameActions";
import { UNVERIFIED_RECOVERY, feeCancelNote, feeLine } from "../../lib/feePayment";
import { color, font, radius, space } from "../../lib/theme";
import { useSportName } from "../../lib/sportNames";
import { APP_NAME } from "../../lib/brand";
import { useUnverifiedMark } from "../../lib/useUnverifiedMark";
import { matchesExpect } from "../../lib/reserve";
import { bookingCancelRow } from "../../lib/cancellationText";
import { deviceTimeZone, zoneNote } from "../../lib/timeLabels";

/**
 * One of the player's bookings: the confirmation right after reserving (?new=1) and the detail
 * screen from Bookings or a notification. Everything shown is read back from the database — the
 * price is the one stored on the booking, the cancellation terms are the club's own cutoff, and
 * cancelling goes through cancel_booking, which decides any refund. Wording matches the website.
 */
export default function Booking() {
  useMinuteTick();   // WS6: free-cancellation cutoff, upcoming and game posting follow the clock while open
  const sportLabel = useSportName();   // the admin catalogue's names, live (#203)
  const p = useLocalSearchParams<{ id: string; new?: string; seen?: string; unverified?: string }>();
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const q = useBooking(signedIn ? p.id : undefined);
  const b = q.data;
  const logos = useClubLogos(b?.club_id ? [b.club_id] : []);   // A+ ticket: the club's logo (initials while it loads or without one)
  // 0.8.0 read rules (Option A): this booking's notices are read when the booking summary has been on screen (half
  // visible, 1 s, in front, same account), each as the exact version shown. Opening the screen alone marks nothing.
  const owner = session.status === "signed-in" ? session.session?.user?.id ?? null : null;
  const screenNotices = useScreenNotices("booking", b?.id, signedIn && q.status === "success" && !!b, owner);
  const seenNotices = useMemo(() => screenNotices.data?.rows.map((n) => ({ id: n.id, rev: n.rev, region: bookingRegion(n) })), [screenNotices.data]);
  const seen = useSeenScreen({ notices: seenNotices, noticesOwner: screenNotices.data?.owner, readVia: "app-booking", scope: "booking" });
  // the first booking is a meaningful moment to ask for notifications (§3.3); asked only while the phone hasn't answered
  const justBooked = p.new === "1" && b?.status === "confirmed";
  // 13 Dec: the card explains before the system question (components/PushExplainer); nothing while push is off
  // What this booking says about money comes from ITS OWN payment record, never from the club's current payment mode
  // (review of #199, round 7, as the website): a club that later moves from fee_online to at_desk does not hide a paid
  // fee or a refund still owed on an earlier booking. No payment record (read successfully) = paid at the club.
  const pay = usePayment(signedIn && b ? b.id : undefined);
  // WS2 (8 Dec): a recovered booking recorded as unverified on this phone stays so on every way back here (Bookings,
  // a link, a restart), not only when opened with ?unverified=1; read again, a booking that now matches is cleared.
  const { read: markRead, clear: clearMark } = useUnverifiedMark(owner, p.id);
  const mark = markRead.kind === "read" ? markRead.mark : null;
  const markStale = !!b && !!mark && matchesExpect(b, mark.expect);
  const [verifiedHere, setVerifiedHere] = useState(false);
  useEffect(() => { if (markStale) { setVerifiedHere(true); clearMark(); } }, [markStale, clearMark]);
  const atDesk = pay.isSuccess && !pay.data;
  // M12.1/M12.4 Model 2: the court is paid at the club and only the booking fee online ('fee_only'). A fee_online
  // booking with a $0 fee has no payment row at all and is shown like a desk booking. Model 1 (court and fee online,
  // demo clubs) is unchanged.
  const feeOnly = pay.data?.kind === "fee_only";
  const deskLike = atDesk;
  // The payment record not read yet (loading, offline, failed): no claim about refunds either way
  const payUnknown = !pay.isSuccess;
  // 0114: any booking with a payment record says what is due back to the player and what has been refunded, one line
  // per currency, whatever the booking's status (a cancelled booking can still have money owed back), and alongside a
  // confirmed booking, never instead of it.
  const moneyQ = useBookingMoney(signedIn && b && pay.data ? b.id : undefined);
  const queryClient = useQueryClient();
  const cancel = useCancellation({
    bookingId: p.id,
    read: async () => {
      void queryClient.invalidateQueries({ queryKey: ["my-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["day-slots"] });
      const r = await q.refetch();
      return r.isError ? "unreachable" : r.data?.status ?? null;
    },
  });

  if (session.status === "loading") return <Loading label="Checking sign-in" />;
  if (!signedIn) return <SignInPrompt title="Sign in to see this booking" body="Your bookings are only shown to you." />;
  // Offline before the first answer: React Query pauses the read and resumes it on reconnect (Games, #141).
  if (q.isPending && q.fetchStatus === "paused") return <Empty title="You're offline" body="Connect to the internet to see this booking." />;
  if (q.isPending) return <Loading label="Loading your booking" />;
  // Only a first load that failed is an error page. A refresh that fails (including the re-read after a cancellation
  // with no answer) keeps the booking on screen, so "couldn't confirm" and Check now stay visible (overnight audit).
  if (isNotOwner(q.error) || isNotOwner(pay.error)) return <NotYourBooking />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!b) return <NotYourBooking />;

  const tz = b.club.timezone;
  const zone = zoneNote(tz, deviceTimeZone(), Date.now());   // D4: testers abroad (start, end and cutoff are club time)
  const minutes = Math.round((Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000);
  const { cutoffAt, free } = cancellation(b.start_at, b.club.cancel_cutoff_hours);
  const directions = directionsUrl(b.club.lat, b.club.lng, b.club.location_url);   // the exact point when there is one
  const freeCancel = b.status === "confirmed" && free;
  const upcoming = b.status === "confirmed" && Date.parse(b.end_at) > Date.now();
  const findPlayers = GAME_WRITES_AVAILABLE && b.status === "confirmed" && Date.parse(b.start_at) > Date.now();
  const cutoffLabel = formatInTimeZone(cutoffAt, tz, "EEE d MMM HH:mm");
  // WS3: recovered after a lost answer, but not matched to what the player chose: no Pay, no "booked" moment from here
  const unverified = mark ? !markStale : p.unverified === "1" && !verifiedHere;
  // Pay is offered only once the record has been read (the payment screen checks again, and stops on its own)
  const payOffered = !unverified && markRead.kind === "read";
  const isNew = p.new === "1" && b.status === "confirmed" && !unverified;
  const price = Number(b.price_usd ?? 0);
  // The price on the club page when the player tapped Reserve (passed by the club page). The booking keeps the
  // database's price; if a club changed its prices in between, the player is told here, on the confirmation, with
  // both amounts (§1, 7 Dec: the change was silent). Only on the confirmation right after booking.
  const seenPrice = p.seen != null && p.seen !== "" && Number.isFinite(Number(p.seen)) ? Number(p.seen) : null;
  // A missing price is never shown as "$0" (review, 4 Dec): the words say to pay at the club without an amount.
  const priceKnown = b.price_usd != null && Number.isFinite(price) && price > 0;
  const payAtClub = priceKnown ? `Pay ${money(price)} at the club.` : "Pay at the club.";
  const fee = Number(b.fee_usd ?? 0);
  // 4 Dec visual review: at a fee_online booking with a fee, "Free until" is the court's; the MatchSlot fee is kept (D1)
  const cancelRow = bookingCancelRow(feeOnly && fee > 0, freeCancel, b.club.cancel_cutoff_hours, pay.data?.status === "paid");

  function confirmCancel() {
    // M1: the account that confirms is the only one the cancellation may be sent for (checked again before sending)
    const owner = session.status === "signed-in" ? session.session?.user?.id ?? null : null;
    const msg = deskLike
      ? freeCancel ? `Nothing was paid through ${APP_NAME}, so there is nothing to refund.` : "This is inside the cutoff. The club is expecting you, so let them know."
      : feeOnly
        ? `${freeCancel ? `The court was never paid through ${APP_NAME}.` : "This is inside the cutoff. The club is expecting you, so let them know."} ${feeCancelNote(pay.data?.status, fee)}`
      : payUnknown ? "We couldn't check this booking's payment. Whatever applies is decided when you cancel and shown on the booking."
      : freeCancel ? "You will be refunded in full." : "This is inside the cutoff: the payment is not refunded.";
    Alert.alert("Cancel this booking?", msg, [
      { text: "Keep it", style: "cancel" },
      { text: "Yes, cancel", style: "destructive", onPress: () => void cancel.submit(owner) },
    ]);
  }

  // Not current: said once. While a cancellation is unresolved its own message says more, so this stays quiet.
  const stale = q.isError && cancel.phase === "idle" && !cancel.problem ? `Couldn't refresh · booking as of ${clock(q.dataUpdatedAt)}` : null;

  const statusLine =
    b.status === "cancelled" ? "Cancelled" : b.status === "no_show" ? "Marked as a no-show"
      : b.status === "pending" ? "Waiting for payment" : b.status === "expired" ? "Not booked because the hold expired" : null;
  const payRead: PaymentRead = pay.isPending && pay.fetchStatus === "paused" ? "offline" : pay.isPending ? "loading"
    : pay.isError && !pay.data ? "failed" : pay.isError ? "stale" : "ready";
  const refunds = pay.data
    ? refundRows(moneyQ.isError || (moneyQ.isPending && moneyQ.fetchStatus === "paused") ? "failed" : moneyQ.isPending ? "loading" : "ready", moneyQ.data)
    : [];
  const { retry: payRetry, ...paid } = paymentRow(payRead, pay.data, { court: price, fee: Number(b.fee_usd ?? 0) }, clock(pay.dataUpdatedAt));

  const cancelBox = (
        <View style={styles.cancelBox}>
      <Text variant="caption" style={{ textAlign: "center" }}>
        {deskLike
          ? freeCancel ? `Free to cancel before ${cutoffLabel}. Nothing was paid through ${APP_NAME}.` : `Less than ${b.club.cancel_cutoff_hours} h before start. Please tell the club.`
          : feeOnly
            ? `${tr(freeCancel ? `Free to cancel the court before ${cutoffLabel}.` : `Less than ${b.club.cancel_cutoff_hours} h before start. Please tell the club.`)} ${tr(feeCancelNote(pay.data?.status, fee))}`
          : payUnknown ? `Free cancellation ends ${cutoffLabel}. We couldn't check this booking's payment.`
          : freeCancel ? `Full refund if you cancel before ${cutoffLabel}.` : `Less than ${b.club.cancel_cutoff_hours} h before start: no refund.`}
      </Text>
      {/* PR-9b: the notice asks the player to tell the club, so give them the way to */}
      {atDesk && !freeCancel && b.club_id && <ClubContactAction clubId={b.club_id} clubName={b.club.name} />}
      <Button
        label={cancel.phase === "sending" ? "Cancelling…" : "Cancel booking"}
        variant="danger"   // a destructive action (review, 4 Dec); it still asks first
        busy={cancel.phase === "sending" || cancel.phase === "checking"}
        onPress={confirmCancel}
      />
    </View>
  );
  return (
    // The last line must clear the phone's navigation bar (Android draws the app behind it).
    <SeenProvider value={seen.ctx}>
    <ScrollView style={styles.page} contentContainerStyle={styles.content} ref={seen.ctx.viewportRef as never} onScroll={seen.ctx.onScroll} scrollEventThrottle={100}>
      <Stack.Screen options={{ title: isNew ? "" : "Booking", headerBackVisible: !isNew, gestureEnabled: !isNew }} />
      {stale ? <Text variant="caption" style={{ color: color.danger }} accessibilityLiveRegion="polite" testID="stale-note">{stale}</Text> : null}
      {isNew && (
        <View style={styles.hero} accessibilityRole="header">
          <View style={styles.tick}><Icon name="check" size={28} color={color.cedar} /></View>
          <Text variant="title" style={{ textAlign: "center" }}>Court booked</Text>
          <Text variant="secondary" style={{ textAlign: "center" }}>
            {/* #147: "paid" only when the payment says so; M12 Model 2: the fee is online, the court at the club */}
            {deskLike ? `Reservation confirmed. ${payAtClub}`
              : feeOnly ? `${pay.data?.status === "paid" ? "Booking fee paid." : "Reservation confirmed."} ${payAtClub}`
              : paid.label === "Paid" ? "Booked and paid." : "Booked."}
          </Text>
          {seenPrice !== null && b.price_usd != null && Number.isFinite(price) && Math.abs(price - seenPrice) >= 0.005 && (
            <Text style={styles.priceChanged} accessibilityRole="alert" testID="booking-price-changed">
              {`The club's price changed while you were booking: this booking is ${money(price)}, not the ${money(seenPrice)} shown before. Its cancellation conditions are below.`}
            </Text>
          )}
        </View>
      )}
      {/* the booking summary: this booking's notices are read when it has been on screen (0.8.0 read rules) */}
      <SeenRegion names={["summary"]}>
      <Ticket
        date={formatInTimeZone(new Date(b.start_at), tz, "EEEE d MMMM")}
        stub={{ weekday: caps(formatInTimeZone(new Date(b.start_at), tz, "EEE")), day: formatInTimeZone(new Date(b.start_at), tz, "d"), month: caps(formatInTimeZone(new Date(b.start_at), tz, "MMM")) }}
        start={hhmm(b.start_at, tz)}
        end={hhmm(b.end_at, tz)}
        place={b.club.name}
        logo={<ClubLogo name={b.club.name} uri={b.club_id ? logos.data?.get(b.club_id) : null} size={36} testID="ticket-club-logo" />}
        sport={b.court ? { key: b.court.sport, label: sportLabel(b.court.sport) } : undefined}
        // Confirmed as a pill; any other status is said once, in the Status row below (with its danger style when cancelled)
        pills={b.status === "confirmed" ? <TicketPill label="Confirmed" tone="ok" icon={<Icon name="checkCircle" size={14} color={color.ok} />} /> : null}
      >
        {/* A+: the club is named in the ticket's summary (with its logo), so it is not repeated as a row */}
        <TicketRow label="Court" value={[b.court?.name, durationLabel(minutes)].filter(Boolean).join(" · ")} />
        {deskLike ? (
          // N5 (as the website's H9, #93): only a confirmed booking is paid at the club; a cancelled, no-show or expired
          // one has nothing to settle there
          b.status === "confirmed"
            ? <TicketRow label="Payment" value={priceKnown ? `${money(price)} at the club` : "At the club"} note="Nothing was charged in the app" />
            : <TicketRow label="Payment" value={`Nothing was paid through ${APP_NAME}`} />
        ) : feeOnly ? (
          <>
            {/* N5, as at the desk: the court is paid at the club only while the booking is confirmed */}
            {b.status === "confirmed" && <TicketRow label="Court price" value={priceKnown ? money(price) : "Set by the club"} note="Pay at the club" />}
            <TicketRow label={`${APP_NAME} fee`} value={feeLine(pay.data?.status, fee).value} note={feeLine(pay.data?.status, fee).note} />
          </>
        ) : (
          // Model 1, and any payment not read yet: "Paid" only when the payment says so; loading, offline, a failed or
          // stale read are each said as such (lib/paymentStatus, #147)
          <TicketRow {...paid} />
        )}
        {refunds.map((r) => <TicketRow key={`${r.label}·${r.value}`} label={r.label} value={r.value} note={r.note} />)}
        <TicketRow
          label={statusLine ? "Status" : cancelRow.label}
          value={statusLine ?? (freeCancel ? `Free until ${formatInTimeZone(cutoffAt, tz, "EEE HH:mm")}` : "Inside the cutoff")}
          note={statusLine ? undefined : cancelRow.note}
          tone={b.status === "cancelled" || b.status === "expired" ? "danger" : undefined}
          last
        />
      </Ticket>
      {zone && <Text variant="caption" style={{ textAlign: "center", marginTop: 6 }} testID="zone-note">{zone}</Text>}
      </SeenRegion>
      {/* Paul, 13 Dec: the notification card comes after the booking details, so the booking is what the person sees first */}
      <PushExplainer when={justBooked} />
      {b.status === "confirmed" ? <RescheduleProposal bookingId={b.id} tz={tz} /> : null}

      {!atDesk && payRetry && (
        <Button label="Try again" variant="quiet" onPress={() => void pay.refetch()} testID="payment-retry" />
      )}

      {cancel.problem && (
        <Text style={cancel.phase === "idle" ? styles.problem : styles.pending} accessibilityRole="alert" accessibilityLiveRegion="polite">{cancel.problem}</Text>
      )}

      {unverified && (
        <Text style={styles.problem} accessibilityRole="alert" testID="booking-unverified">{UNVERIFIED_RECOVERY}</Text>
      )}

      <View style={styles.actions}>
        {feeOnly && b.status === "pending" && payOffered && (
          <Button label="Pay booking fee" testID="booking-pay" onPress={() => router.push({ pathname: "/pay/[id]", params: { id: b.id } })} />
        )}
        {/* one primary action per area (Direction A): when the fee can be paid, that is it */}
        {isNew && <Button label="See it in Bookings" variant={feeOnly && b.status === "pending" && payOffered ? "secondary" : "primary"} onPress={() => router.dismissTo("/bookings")} />}
        {/* Paul 26 Dec (A5): the two secondary actions share one row (they wrap at large text), so the primary stands out */}
        {/* Main M7 nit: no empty row (and no extra gap) when neither action shows, e.g. on past bookings */}
        {((upcoming && !!directions) || findPlayers) && <View style={styles.pairRow}>
          {upcoming && directions && (
            <View style={styles.pairItem}><Button label="Directions" variant="secondary" onPress={() => void Linking.openURL(directions)} /></View>
          )}
          {findPlayers && (
            // J6 path A: open this booking to other players (the game screen handles an already-posted booking)
            <View style={styles.pairItem}><Button label="Find players" variant="secondary" onPress={() => router.push({ pathname: "/games/post", params: { booking: b.id } })} testID="find-players" /></View>
          )}
        </View>}
        {isNew && <Button label="Done" variant="quiet" onPress={() => router.dismissTo("/courts")} />}
      </View>

      {upcoming && cancel.phase === "uncertain" && (
        <Button label="Check now" variant="secondary" onPress={() => void cancel.check()} />
      )}
      {/* 12 Dec: Cancel only until the start (the server refuses after it: booking_started); kept while a cancellation is
          being sent or checked, so its outcome stays on screen */}
      {upcoming && cancel.phase !== "uncertain" && (
        <BeforeStart startAt={b.start_at} after={cancel.phase === "sending" || cancel.phase === "checking" ? cancelBox : (
          <Text variant="caption" style={{ textAlign: "center" }} testID="cancel-started">{ERRORS.booking_started}</Text>
        )}>
          {cancelBox}
        </BeforeStart>
      )}
    </ScrollView>
    </SeenProvider>
  );
}

const styles = StyleSheet.create({
  pairRow: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  pairItem: { flexGrow: 1, flexBasis: 150 },
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, gap: space.lg, paddingBottom: 48 },
  hero: { alignItems: "center", gap: 6, marginBottom: 4 },   // A+: centred confirmation
  priceChanged: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21, color: color.warnInk },
  tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  problem: { fontFamily: font.semibold, fontSize: 15, color: color.danger },
  pending: { fontFamily: font.semibold, fontSize: 15, color: color.warnInk },
  actions: { gap: 10 },
  cancelBox: { gap: 6, marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: color.line, borderRadius: radius.md },
});

/** "HH:MM" of a past successful read, on the phone's clock (as the Games list's "games as of"). */
function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

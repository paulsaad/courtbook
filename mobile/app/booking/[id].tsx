import { Alert, Linking, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { hhmm } from "@shared/time";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Ticket, TicketRow } from "../../components/Ticket";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { useSession } from "../../lib/session";
import { cancellation, useBooking, usePayment } from "../../lib/bookings";
import { directionsUrl } from "@shared/places";
import { money } from "../../lib/queries";
import { paymentRow, type PaymentRead } from "../../lib/paymentStatus";
import { durationLabel } from "../../lib/courts";
import { sportName } from "../../lib/days";
import { useCancellation } from "../../lib/cancel";
import { ClubContactAction } from "../../components/ClubContactAction";
import { GAME_WRITES_AVAILABLE } from "../../lib/gameActions";
import { color, font, radius, space } from "../../lib/theme";

/**
 * One of the player's bookings: the confirmation right after reserving (?new=1) and the detail
 * screen from Bookings or a notification. Everything shown is read back from the database — the
 * price is the one stored on the booking, the cancellation terms are the club's own cutoff, and
 * cancelling goes through cancel_booking, which decides any refund. Wording matches the website.
 */
export default function Booking() {
  const p = useLocalSearchParams<{ id: string; new?: string }>();
  const session = useSession();
  const insets = useSafeAreaInsets();
  const signedIn = session.status === "signed-in";
  const q = useBooking(signedIn ? p.id : undefined);
  const b = q.data;
  const atDesk = b?.club.payment_mode === "at_desk";
  const pay = usePayment(signedIn && b && !atDesk ? b.id : undefined);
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
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!b) return <Empty title="Booking not found" body="It isn't one of your bookings." action="Go to Bookings" onAction={() => router.dismissTo("/bookings")} />;

  const tz = b.club.timezone;
  const minutes = Math.round((Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000);
  const { cutoffAt, free } = cancellation(b.start_at, b.club.cancel_cutoff_hours);
  const directions = directionsUrl(b.club.lat, b.club.lng, b.club.location_url);   // the exact point when there is one
  const freeCancel = b.status === "confirmed" && free;
  const upcoming = b.status === "confirmed" && Date.parse(b.end_at) > Date.now();
  const cutoffLabel = formatInTimeZone(cutoffAt, tz, "EEE d MMM HH:mm");
  const isNew = p.new === "1" && b.status === "confirmed";
  const price = Number(b.price_usd ?? 0);

  function confirmCancel() {
    const msg = atDesk
      ? freeCancel ? "Nothing was paid through CourtBook, so there is nothing to refund." : "This is inside the cutoff — the club is expecting you, so let them know."
      : freeCancel ? "You will be refunded in full." : "This is inside the cutoff: the payment is not refunded.";
    Alert.alert("Cancel this booking?", msg, [
      { text: "Keep it", style: "cancel" },
      { text: "Yes, cancel", style: "destructive", onPress: () => void cancel.submit() },
    ]);
  }

  // Not current: said once. While a cancellation is unresolved its own message says more, so this stays quiet.
  const stale = q.isError && cancel.phase === "idle" && !cancel.problem ? `Couldn't refresh · booking as of ${clock(q.dataUpdatedAt)}` : null;

  const statusLine =
    b.status === "cancelled" ? "Cancelled" : b.status === "no_show" ? "Marked as a no-show"
      : b.status === "pending" ? "Waiting for payment" : b.status === "expired" ? "Not booked — the hold expired" : null;
  const payRead: PaymentRead = pay.isPending && pay.fetchStatus === "paused" ? "offline" : pay.isPending ? "loading"
    : pay.isError && !pay.data ? "failed" : pay.isError ? "stale" : "ready";
  const { retry: payRetry, ...paid } = paymentRow(payRead, pay.data, { court: price, fee: Number(b.fee_usd ?? 0) }, clock(pay.dataUpdatedAt));

  return (
    // The last line must clear the phone's navigation bar (Android draws the app behind it).
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingBottom: 48 + insets.bottom }]}>
      <Stack.Screen options={{ title: isNew ? "" : "Booking", headerBackVisible: !isNew, gestureEnabled: !isNew }} />
      {stale ? <Text variant="caption" style={{ color: color.danger }} accessibilityLiveRegion="polite" testID="stale-note">{stale}</Text> : null}
      {isNew && (
        <View style={styles.hero} accessibilityRole="header">
          <View style={styles.tick}><Icon name="check" size={28} color={color.onDark} strokeWidth={2.6} /></View>
          <Text variant="title">Court booked</Text>
          <Text variant="secondary">
            {atDesk ? `Reservation confirmed. Pay ${money(price)} at the club.` : paid.label === "Paid" ? "Booked and paid." : "Booked."}
          </Text>
        </View>
      )}

      <Ticket
        date={formatInTimeZone(new Date(b.start_at), tz, "EEEE d MMMM")}
        start={hhmm(b.start_at, tz)}
        end={hhmm(b.end_at, tz)}
        sport={b.court ? { key: b.court.sport, label: sportName(b.court.sport) } : undefined}
      >
        <TicketRow label="Club" value={b.club.name} />
        <TicketRow label="Court" value={[b.court?.name, durationLabel(minutes)].filter(Boolean).join(" · ")} />
        {atDesk ? (
          // N5 (as the website's H9, #93): only a confirmed booking is paid at the club; a cancelled, no-show or expired
          // one has nothing to settle there
          b.status === "confirmed"
            ? <TicketRow label="Payment" value={`${money(price)} at the club`} note="Nothing was charged in the app" />
            : <TicketRow label="Payment" value="Nothing was paid through CourtBook" />
        ) : (
          // "Paid" only when the payment says so (lib/paymentStatus; before M12 in-app payments)
          <TicketRow {...paid} />
        )}
        <TicketRow
          label={statusLine ? "Status" : "Cancellation"}
          value={statusLine ?? (freeCancel ? `Free until ${formatInTimeZone(cutoffAt, tz, "EEE HH:mm")}` : "Inside the cutoff")}
          note={statusLine ? undefined : freeCancel ? `${b.club.cancel_cutoff_hours} hours before you play` : `Less than ${b.club.cancel_cutoff_hours} h before start — please tell the club`}
          tone={b.status === "cancelled" || b.status === "expired" ? "danger" : undefined}
          last
        />
      </Ticket>

      {!atDesk && payRetry && (
        <Button label="Try again" variant="quiet" onPress={() => void pay.refetch()} testID="payment-retry" />
      )}

      {cancel.problem && (
        <Text style={cancel.phase === "idle" ? styles.problem : styles.pending} accessibilityRole="alert" accessibilityLiveRegion="polite">{cancel.problem}</Text>
      )}

      <View style={styles.actions}>
        {isNew && <Button label="See it in Bookings" onPress={() => router.dismissTo("/bookings")} />}
        {upcoming && directions && (
          <Button label="Directions" variant="secondary" onPress={() => void Linking.openURL(directions)} />
        )}
        {GAME_WRITES_AVAILABLE && b.status === "confirmed" && Date.parse(b.start_at) > Date.now() && (
          // J6 path A: open this booking to other players (the game screen handles an already-posted booking)
          <Button label="Find players" variant="secondary" onPress={() => router.push({ pathname: "/games/post", params: { booking: b.id } })} testID="find-players" />
        )}
        {isNew && <Button label="Done" variant="quiet" onPress={() => router.dismissTo("/courts")} />}
      </View>

      {upcoming && cancel.phase === "uncertain" && (
        <Button label="Check now" variant="secondary" onPress={() => void cancel.check()} />
      )}
      {upcoming && cancel.phase !== "uncertain" && (
        <View style={styles.cancelBox}>
          <Text variant="caption" style={{ textAlign: "center" }}>
            {atDesk
              ? freeCancel ? `Free to cancel before ${cutoffLabel}. Nothing was paid through CourtBook.` : `Less than ${b.club.cancel_cutoff_hours} h before start — please tell the club.`
              : freeCancel ? `Full refund if you cancel before ${cutoffLabel}.` : `Less than ${b.club.cancel_cutoff_hours} h before start: no refund.`}
          </Text>
          {/* PR-9b: the notice asks the player to tell the club, so give them the way to */}
          {atDesk && !freeCancel && b.club_id && <ClubContactAction clubId={b.club_id} clubName={b.club.name} />}
          <Button
            label={cancel.phase === "sending" ? "Cancelling…" : "Cancel booking"}
            variant="quiet"
            busy={cancel.phase === "sending" || cancel.phase === "checking"}
            onPress={confirmCancel}
          />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, gap: space.lg, paddingBottom: 48 },
  hero: { alignItems: "flex-start", gap: 6, marginBottom: 4 },
  tick: { width: 52, height: 52, borderRadius: 26, backgroundColor: color.cedar, alignItems: "center", justifyContent: "center", marginBottom: 6 },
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

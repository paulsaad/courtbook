import { tr } from "../lib/i18n";
import { money } from "../lib/queries";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { connectivity } from "../lib/connectivityLive";
import { hhmm } from "@shared/time";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { Button } from "./Button";
import { useSession } from "../lib/session";
import { reservations, type Selection } from "../lib/pendingReservation";
import { useAnnounce } from "../lib/announce";
import { shortDate } from "../lib/days";
import { color, font, radius, space } from "../lib/theme";

/**
 * Mounted once at the root. Tells the store who is signed in, and asks it to look again when the
 * connection returns or the app comes back to the front. Refreshes bookings and times when an
 * attempt resolves as booked.
 */
export function PendingReservationWatcher() {
  const session = useSession();
  const queryClient = useQueryClient();
  const store = reservations();
  const userId = session.status === "signed-in" ? session.session.user.id : null;

  useEffect(() => {
    if (session.status !== "loading") void store.setUser(userId);
  }, [session.status, userId, store]);
  useEffect(() => connectivity.subscribeReachable((online) => { if (online) store.recheckIfWaiting(); }), [store]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") store.recheckIfWaiting(); });
    return () => sub.remove();
  }, [store]);

  const seen = useRef<string | null>(null);
  useEffect(() => store.subscribe(() => {
    const o = store.getState().outcome;
    if (o?.kind === "booked" && seen.current !== o.bookingId) {
      seen.current = o.bookingId;
      void queryClient.invalidateQueries({ queryKey: ["my-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["day-slots"] });
    }
  }), [store, queryClient]);
  return null;
}

export function describe(sel: Selection): string {
  return `${sel.clubName} · ${shortDate(sel.date)}, ${hhmm(sel.start, sel.timezone)} · ${sel.courtName}`;
}

/**
 * The player's unresolved reservation, on the screens they go to next (Home, Courts, Bookings,
 * another club). Stays until the database has answered; "Check now" only reads, never re-sends.
 * After it resolves away from the club's screen, says how it ended once.
 */
/**
 * What the banner says about a booking the token check found. It may be found long after it was made (the app was
 * closed), by which time the club may have cancelled it or its hold may have expired: "went through" only when it is
 * confirmed now; otherwise its status, in the booking page's words (2 Dec).
 */
export function foundTitle(status: string): { title: string; ok: boolean } {
  switch (status) {
    case "confirmed": return { title: "Your booking went through", ok: true };
    case "cancelled": return { title: "Booking made, then cancelled", ok: false };
    case "expired": return { title: "Not booked because the hold expired", ok: false };
    case "pending": return { title: "Court held, waiting for payment", ok: false };
    case "no_show": return { title: "Marked as a no-show", ok: false };
    default: return { title: "Check this booking", ok: false };
  }
}

/** Why nothing was booked. P0: a price change is said with the new amount; the club screen asks to accept it. */
export function notBookedText(o: { kind: "not-booked"; message: string } | { kind: "price-changed"; now: { total: number } }): string {
  return o.kind === "price-changed"
    ? `The price changed to ${money(o.now.total)} in all before anything was booked. Nothing was booked. Open the club to check the new price.`
    : o.message;
}

export function PendingReservationBanner({ style }: { style?: object }) {
  const store = reservations();
  const s = useSyncExternalStore(store.subscribe, store.getState);
  const mine = s.pending && s.userId && s.pending.userId === s.userId ? s.pending : null;
  const outcome = s.outcome && s.outcome.userId === s.userId ? s.outcome : null;
  // A booking's outcome must be heard by screen-reader users, who may be elsewhere on the screen (lib/announce.ts).
  useAnnounce(mine ? (s.phase === "sending" ? null : `Booking not confirmed yet. ${s.note ?? ""}`.trim())
    : outcome ? (outcome.kind === "booked" ? `${foundTitle(outcome.status).title}. ${describe(outcome.sel)}` : `Booking not made. ${notBookedText(outcome)}`)
    : null);

  if (mine) {
    const busy = s.phase === "sending" || s.phase === "checking";
    return (
      <View style={[styles.card, styles.waiting, style]} accessibilityRole="alert" testID="pending-banner">
        <View style={styles.head}>
          <Icon name="clock" size={20} color={color.warnInk} />
          <Text style={[styles.title, { color: color.warnInk }]}>Booking not confirmed yet</Text>
        </View>
        <Text variant="strong">{describe(mine.sel)}</Text>
        <Text variant="secondary">{s.phase === "sending" ? "Reserving…" : s.note}</Text>
        <Text variant="caption">You can't reserve another court until we know.</Text>
        <Button label={s.phase === "checking" ? "Checking…" : s.phase === "sending" ? "Reserving…" : "Check now"} variant="secondary" busy={busy} onPress={() => void store.check()} />
      </View>
    );
  }

  const o = s.outcome && s.outcome.userId === s.userId ? s.outcome : null;
  if (!o) return null;
  if (o.kind === "booked") {
    const { title, ok } = foundTitle(o.status);
    return (
      <View style={[styles.card, ok ? styles.done : styles.ended, style]} accessibilityRole="alert" testID="pending-banner">
        <View style={styles.head}>
          {ok ? <Icon name="check" size={20} color={color.cedarDeep} strokeWidth={2.4} /> : null}
          <Text style={[styles.title, ok ? { color: color.cedarDeep } : null, { flex: 1 }]}>{title}</Text>
          <Close onPress={() => store.acknowledge()} />
        </View>
        <Text variant="strong">{describe(o.sel)}</Text>
        <Button label="View booking" onPress={() => { store.acknowledge(); router.push({ pathname: "/booking/[id]", params: { id: o.bookingId } }); }} />
      </View>
    );
  }
  return (
    <View style={[styles.card, styles.ended, style]} accessibilityRole="alert" testID="pending-banner">
      <View style={styles.head}>
        <Text style={[styles.title, { flex: 1 }]}>Booking not made</Text>
        <Close onPress={() => store.acknowledge()} />
      </View>
      <Text variant="strong">{describe(o.sel)}</Text>
      <Text variant="secondary">{notBookedText(o)}</Text>
    </View>
  );
}

function Close({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr("Dismiss")} hitSlop={12} onPress={onPress} style={styles.close}>
      <Icon name="close" size={18} color={color.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: 1, padding: space.lg, gap: 6 },
  waiting: { backgroundColor: color.warnSoft, borderColor: "#EBCF8F" },
  done: { backgroundColor: color.cedarSoft, borderColor: "#B9DCC6" },
  ended: { backgroundColor: color.card, borderColor: color.line },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontFamily: font.semibold, fontSize: 16, lineHeight: 21, color: color.ink },
  close: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
});

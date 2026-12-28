import { useRef, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { StyleSheet, View } from "react-native";
import { Button } from "./Button";
import { Text } from "./Text";
import { unverifiedBookings } from "../lib/unverifiedBookings";
import { confirmRecovery, reconcile, type ReconcileDeps, type Reconciliation, type RecoveryRow, type ResetResult } from "../lib/paymentRecovery";
import { liveReconcileDeps } from "../lib/paymentRecoveryLive";
import { color, font } from "../lib/theme";

export const RECOVERY_TEXT = {
  check: "Check my bookings",
  checking: "Checking with MatchSlot…",
  certainTitle: "MatchSlot has no payment in progress for these bookings",
  certainNone: "You have no booking waiting for payment. Nothing was taken by this phone.",
  certainBody: "Check the club, court, time and price of each booking waiting for payment. Resume payments only if they are the bookings you chose; otherwise release the court.",
  resume: "Resume payments",
  resuming: "Checking again…",
  uncertain: "A payment for one of your bookings is still being processed, or its result isn't known yet. Payment stays paused so you're not charged twice. Check again in a few minutes.",
  offline: "You're offline. Payment stays paused until MatchSlot can be reached.",
  failed: "We couldn't reach MatchSlot to check your bookings. Payment stays paused. Try again.",
  accountChanged: "You're signed in with a different account now. Payment stays paused.",
  changed: "Something changed since you checked (a payment or booking was updated). Check again.",
  stale: "That check is too old. Check again.",
  done: "Payments resumed. Each booking is still checked before you pay.",
  waiting: "Waiting for payment",
  notPayable: "Not waiting for payment",
  inProgress: "Payment in progress",
} as const;

const RESULT_TEXT: Record<Exclude<ResetResult, "reset" | "not-damaged">, string> = {
  uncertain: RECOVERY_TEXT.uncertain, changed: RECOVERY_TEXT.changed, stale: RECOVERY_TEXT.stale, offline: RECOVERY_TEXT.offline,
  "account-changed": RECOVERY_TEXT.accountChanged, failed: RECOVERY_TEXT.failed,
};

const when = (r: RecoveryRow) => { try { return formatInTimeZone(r.startAt, r.tz, "EEE d MMM, HH:mm"); } catch { return ""; } };
const rowLabel = (r: RecoveryRow) => (r.verdict === "payable" ? RECOVERY_TEXT.waiting : r.verdict === "uncertain" ? RECOVERY_TEXT.inProgress : RECOVERY_TEXT.notPayable);

/**
 * Shown on the payment screen while the record of this account's bookings can't be read (payGate "mark-unreadable").
 * Nothing is unlocked by a tap alone: a fresh check with the server, shown here, then a second check on "Resume
 * payments" that must say the same (lib/paymentRecovery.ts). Anything uncertain keeps payment paused.
 */
export function PaymentRecovery({ userId, bookingId, onRecovered, deps = liveReconcileDeps }: { userId: string; bookingId: string; onRecovered: () => void; deps?: ReconcileDeps }) {
  const [busy, setBusy] = useState<"check" | "resume" | null>(null);
  const [seen, setSeen] = useState<Reconciliation | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const live = useRef(userId);
  live.current = userId;

  const check = async () => {
    const who = userId;
    setBusy("check"); setNote(null); setSeen(null);
    const r = await reconcile(deps, who, bookingId);
    if (live.current !== who) return;
    setBusy(null);
    if (r.kind === "done") setSeen(r);
    else setNote(r.kind === "offline" ? RECOVERY_TEXT.offline : r.kind === "account-changed" ? RECOVERY_TEXT.accountChanged : RECOVERY_TEXT.failed);
  };

  const resume = async () => {
    if (!seen || seen.kind !== "done" || !seen.certain) return;
    const who = userId;
    setBusy("resume"); setNote(null);
    let res: ResetResult;
    try { res = await confirmRecovery(deps, unverifiedBookings(), seen); } catch { res = "failed"; }
    if (live.current !== who) return;
    setBusy(null);
    if (res === "reset" || res === "not-damaged") { setSeen(null); setNote(RECOVERY_TEXT.done); onRecovered(); return; }
    setSeen(null); setNote(RESULT_TEXT[res]);
  };

  const done = seen?.kind === "done" ? seen : null;
  return (
    <View style={styles.box} testID="payment-recovery">
      {done && (
        <View style={styles.rows} testID={done.certain ? "recovery-certain" : "recovery-uncertain"}>
          {done.certain && <Text variant="body" style={styles.title}>{RECOVERY_TEXT.certainTitle}</Text>}
          {done.rows.filter((r) => r.club).map((r) => (
            <View key={r.bookingId} style={styles.row} testID={`recovery-row-${r.bookingId}`}>
              <Text variant="body" noTranslate>{[r.club, r.court, when(r), r.priceUsd != null ? `$${r.priceUsd}` : null].filter(Boolean).join(" · ")}</Text>
              <Text variant="secondary">{rowLabel(r)}</Text>
            </View>
          ))}
          <Text variant="body" style={done.certain ? undefined : styles.problem}>
            {done.certain ? (done.rows.length === 0 ? RECOVERY_TEXT.certainNone : RECOVERY_TEXT.certainBody) : RECOVERY_TEXT.uncertain}
          </Text>
        </View>
      )}
      {note && <Text variant="body" style={note === RECOVERY_TEXT.done ? undefined : styles.problem} accessibilityLiveRegion="polite" testID="recovery-note">{note}</Text>}
      {done?.certain ? (
        <Button testID="recovery-resume" label={busy === "resume" ? RECOVERY_TEXT.resuming : RECOVERY_TEXT.resume} busy={busy === "resume"} disabled={busy !== null} onPress={() => void resume()} />
      ) : (
        <Button testID="recovery-check" variant="secondary" label={busy === "check" ? RECOVERY_TEXT.checking : RECOVERY_TEXT.check} busy={busy === "check"} disabled={busy !== null} onPress={() => void check()} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 10 },
  rows: { gap: 6 },
  row: { gap: 2 },
  title: { fontFamily: font.semibold },
  problem: { fontFamily: font.semibold, color: color.danger },
});

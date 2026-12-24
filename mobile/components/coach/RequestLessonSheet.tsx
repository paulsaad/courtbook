/**
 * "Request a lesson" (isolated development; COACH-BOOKING-PLAN.md): offering → day → start time inside the coach's free
 * windows at the chosen club → optional note → Send. One attempt token per open sheet, so a double tap or a retry after a
 * lost answer is the same request on the server. The coach answers; nothing is booked or paid here.
 */
import { tr } from "../../lib/i18n";
import { useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { TextInput } from "../TextInput";
import * as Crypto from "expo-crypto";
import { useQueryClient } from "@tanstack/react-query";
import { coachKey } from "../../lib/coaches";
import { useWindowInsets } from "../../lib/insets";
import { Text } from "../Text";
import { Icon } from "../Icon";
import { Button } from "../Button";
import { Chip } from "../Chip";
import { shortDate } from "../../lib/days";
import { usd, type Offering } from "../../lib/coach/contract";
import { lessonRequestsKey as requestsKey, MAX_PENDING, REQUEST_WORDS, NOTE_MAX, requestExpiry, requestLesson, requestProblem, freeStarts, startsByDay, freeTimesKey, useCoachFreeTimes } from "../../lib/coach/requests";
import { clubLocalToUtc, hhmm, todayIn } from "@shared/time";
import { color, MAX_FONT_SCALE, radius, space, TOUCH } from "../../lib/theme";

export const SENT_TEXT = "Request sent. The coach will accept or decline; you'll see the answer in My lessons.";

type Props = {
  visible: boolean; onClose: () => void; coachId: string; coachName: string;
  club: { id: string; name: string; timezone: string } | undefined;
  offerings: Offering[]; sportName: (s: string) => string;
  /** the player's requests still waiting (at most MAX_PENDING), and those with this coach (at most 1) */
  pending: number; pendingWithCoach: number;
};

export function RequestLessonSheet({ visible, onClose, coachId, coachName, club, offerings: all, sportName, pending, pendingWithCoach }: Props) {
  const offerings = all.filter((o) => o.kind !== "group");   // provisional requirement: individual lessons only
  const insets = useWindowInsets();
  const qc = useQueryClient();
  const [token] = useState(() => Crypto.randomUUID());   // one request per opened sheet (retries reuse it)
  const [offering, setOffering] = useState<Offering | null>(offerings.length === 1 ? offerings[0] : null);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // WS14 (Main 0173): the club stopped taking lessons (hidden or retired) after this sheet opened: nothing was created;
  // Send stays off for this place, and the coach page reads its places again (the club may no longer be offered)
  const [placeGone, setPlaceGone] = useState<string | null>(null);
  const tz = club?.timezone ?? "Asia/Beirut";
  // CR-2: the coach's own free times from the server (workspace hours and days off, minus booked lessons)
  const from = todayIn(tz);
  const freeQ = useCoachFreeTimes(coachId, club?.id ?? null, from, visible);
  const free = freeQ.data?.available ? freeQ.data.free : null;
  const openDays = useMemo(() => (offering && free ? startsByDay(freeStarts(free, offering.minutes), tz) : []), [free, offering, tz]);
  const starts = day ? (openDays.find((d) => d.day === day)?.times ?? []).map((t) => t.label) : [];
  const withCoach = pendingWithCoach >= 1;
  const full = withCoach || pending >= MAX_PENDING;
  const ready = !!offering?.id && !!day && !!time && !busy && !sent && !full && placeGone !== (club?.id ?? null);
  const expires = day && time ? requestExpiry(new Date(), clubLocalToUtc(day, time, tz)) : null;

  const send = async () => {
    if (!offering?.id || !day || !time) return;
    const input = { coachId, offeringId: offering.id, start: clubLocalToUtc(day, time, tz), placeClubId: club?.id ?? null, note, token };
    const p = requestProblem(input, Date.now(), pending, pendingWithCoach);
    if (p) { setProblem(p); return; }
    setBusy(true); setProblem(null);
    const r = await requestLesson(input);
    setBusy(false);
    if (!r.ok) {
      setProblem(r.text);
      if (r.code === "coach_time_taken" || r.code === "request_in_past") { setTime(null); void qc.invalidateQueries({ queryKey: freeTimesKey(coachId, club?.id ?? null, from) }); }
      if (r.code === "place_unavailable") { setPlaceGone(club?.id ?? null); setTime(null); void qc.invalidateQueries({ queryKey: coachKey(coachId) }); void qc.invalidateQueries({ queryKey: freeTimesKey(coachId, club?.id ?? null, from) }); }
      return;
    }
    setSent(true);
    void qc.invalidateQueries({ queryKey: requestsKey });
  };
  const close = () => { if (!busy) onClose(); };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      {/* the note field and Send stay above the keyboard (a Modal is outside the screen's KeyboardAware): same as the
          name and safety sheets */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" testID="request-sheet-keyboard">
      <Pressable style={styles.scrim} onPress={close} accessibilityRole="button" accessibilityLabel={tr("Close")} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]} testID="request-sheet">
        <View style={styles.head}>
          <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{`Request a lesson with ${coachName}`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Close")} onPress={close} style={styles.close}><Icon name="close" size={22} /></Pressable>
        </View>
        {sent ? (
          <View style={styles.body}>
            <Text testID="request-sent" accessibilityRole="alert">{SENT_TEXT}</Text>
            <Button label="Done" onPress={onClose} testID="request-done" />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {full ? <Text style={{ color: color.danger }} accessibilityRole="alert" testID="request-full">{withCoach ? REQUEST_WORDS.request_limit_coach : `You already have ${MAX_PENDING} requests waiting. Wait for an answer or withdraw one in My lessons.`}</Text> : null}
            <Text variant="label">Lesson</Text>
            <View style={styles.wrap} accessibilityRole="radiogroup">
              {offerings.map((o) => (
                <Chip key={o.id ?? `${o.sport}-${o.minutes}`} role="radio" selected={offering?.id === o.id}
                  label={`${sportName(o.sport)} · ${o.minutes} min · ${usd(o.price_cents)}`}
                  onPress={() => { setOffering(o); setDay(null); setTime(null); }} testID={`request-offering-${o.id}`} />
              ))}
            </View>
            {offering ? <>
              <Text variant="label">{club ? `Day (free times at ${club.name})` : "Day"}</Text>
              {freeQ.isLoading ? <Text variant="secondary" testID="request-loading">Loading the coach&apos;s free times…</Text>
              : freeQ.isError || (freeQ.data && !freeQ.data.available) ? <Text variant="secondary" testID="request-free-failed">Couldn&apos;t load the coach&apos;s free times. Close and try again.</Text>
              : openDays.length ? (
                <View style={styles.wrap} accessibilityRole="radiogroup">
                  {openDays.map((d) => <Chip key={d.day} role="radio" selected={day === d.day} label={shortDate(d.day)} onPress={() => { setDay(d.day); setTime(null); }} testID={`request-day-${d.day}`} />)}
                </View>
              ) : <Text variant="secondary" testID="request-no-days">No free time for this lesson in the next 7 days. Try another lesson or club.</Text>}
            </> : null}
            {day ? <>
              <Text variant="label">Start</Text>
              <View style={styles.wrap} accessibilityRole="radiogroup">
                {starts.map((t) => <Chip key={t} role="radio" selected={time === t} label={t} onPress={() => setTime(t)} testID={`request-time-${t}`} />)}
              </View>
            </> : null}
            {time ? <>
              <Text variant="label">Note for the coach (optional)</Text>
              <TextInput value={note} onChangeText={setNote} multiline maxLength={NOTE_MAX + 50} placeholder={tr("Your level, what you want to work on")}
                placeholderTextColor={color.booked} accessibilityLabel={tr("Note for the coach")} maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.input} testID="request-note" />
              {expires ? <Text variant="caption" testID="request-expiry">{`If ${coachName} doesn't answer by ${shortDate(expires.toLocaleDateString("en-CA", { timeZone: tz }))} ${hhmm(expires.toISOString(), tz)}, the request expires.`}</Text> : null}
              <Text variant="caption">Times are the club&apos;s local time. Nothing is paid in the app: you pay the coach directly. A court is not booked for you.</Text>
            </> : null}
            {problem ? <Text style={{ color: color.danger }} accessibilityRole="alert" testID="request-problem">{problem}</Text> : null}
            <Button label="Send request" busy={busy} disabled={!ready} onPress={() => void send()} testID="request-send" />
          </ScrollView>
        )}
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(15,21,18,0.35)" },
  sheet: { backgroundColor: color.card, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: "90%" },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.xl, paddingTop: space.lg },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center", marginRight: -space.md },
  body: { padding: space.xl, gap: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  input: { borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, minHeight: 80, textAlignVertical: "top", color: color.ink },
});

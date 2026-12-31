import { DISPLAY_LOCALE, tr } from "../lib/i18n";
import { KeyboardAware } from "../components/KeyboardAware";
import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../components/Button";
import { Field } from "../components/desk/form";
import { hhmm } from "@shared/time";
import { usePullRefresh } from "../lib/pullRefresh";
import { Text } from "../components/Text";
import { Card, SectionTitle } from "../components/desk/ui";
import { Loading } from "../components/StateView";
import { SignInPrompt } from "../components/SignInPrompt";
import { TZ, offline, Offline } from "../components/coach/LessonRow";
import { useSession } from "../lib/session";
import { useSportName } from "../lib/sportNames";
import { acceptLink, leaveLesson, lessonChatsKey, LINK_CODE, readMyLessons, usd } from "../lib/coach/contract";
import { Alert } from "react-native";
import { color, space } from "../lib/theme";
import { deviceTimeZone, zoneNote } from "../lib/timeLabels";
import { useLessonRequests } from "../lib/coach/requests";
import { PlayerRequests } from "../components/coach/RequestRows";

/** A player's coaching lessons: when, where, with whom, and what they still owe the coach (their own figures only). */
export default function MyLessons() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const sport = useSportName();
  const requests = useLessonRequests(signedIn);
  const q = useQuery({ queryKey: ["my-lessons", signedIn ? session.session.user.id : ""], enabled: signedIn, staleTime: 0,
    queryFn: async () => { const r = await readMyLessons(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const pull = usePullRefresh(() => Promise.all([q.refetch(), requests.refetch()]));
  const [leaving, setLeaving] = useState<string | null>(null);
  const [left, setLeft] = useState<{ ok: boolean; text: string } | null>(null);
  const leave = (id: string) => Alert.alert("Leave this lesson?", "Your coach is told, and the time is free in your calendar again.", [
    { text: "Keep it", style: "cancel" },
    { text: "Leave", style: "destructive", onPress: () => {
      setLeaving(id);
      void leaveLesson(id).then((r) => {
        setLeaving(null);
        setLeft(r.ok ? { ok: true, text: "You left the lesson; your coach was told." } : { ok: false, text: r.text });
        void q.refetch();
      });
    } },
  ]);
  if (!signedIn) return <><Stack.Screen options={{ title: "My lessons" }} /><SignInPrompt title="Sign in to see your lessons" body="Lessons your coach adds for you appear here." /></>;
  const now = Date.now();
  const all = (q.data ?? []).slice().sort((a, b) => a.start.localeCompare(b.start));
  const ahead = all.filter((l) => new Date(l.start).getTime() + l.minutes * 60_000 > now);
  const before = all.filter((l) => !ahead.includes(l)).reverse();
  const row = (l: (typeof all)[number]) => (
    <Card key={l.id}>
      <Text variant="label">{new Date(l.start).toLocaleDateString(DISPLAY_LOCALE, { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })} · {hhmm(l.start, TZ)}</Text>
      <Text>{sport(l.sport)} · {l.kind === "group" ? "Group lesson" : "Lesson"} {tr("with {0}").split("{0}")[0]}<Text style={{ color: color.cedar }} onPress={() => router.push({ pathname: "/coaches/[id]", params: { id: l.coach_id } })}>{l.coach_name}</Text></Text>
      {l.place ? <Text variant="secondary">{l.place}</Text> : null}
      {l.status === "cancelled" ? <Text style={{ color: color.danger }}>Cancelled</Text>
        : <Text variant="caption">{usd(l.price_cents)}{l.paid_cents >= l.price_cents ? " · paid" : l.paid_cents ? ` · ${usd(l.paid_cents)} paid` : " · to pay the coach"}</Text>}
      {/* the lesson chat stays readable after the lesson; the server says when it is closed for new messages */}
      <Button variant="secondary" label="Message the coach" onPress={() => router.push({ pathname: "/lesson-chat/[id]", params: { id: l.id } })} testID={`my-lesson-chat-${l.id}`} />
      {/* parity with the website (My lessons → Leave this lesson): an upcoming lesson the player is still in */}
      {l.status !== "cancelled" && new Date(l.start).getTime() + l.minutes * 60_000 > Date.now()
        ? <Button variant="quiet" label="Leave this lesson" busy={leaving === l.id} onPress={() => leave(l.id)} testID={`my-lesson-leave-${l.id}`} /> : null}
    </Card>
  );
  return (
    <KeyboardAware>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="my-lessons"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      <Stack.Screen options={{ title: "My lessons" }} />
      {offline(q) ? <Offline what="Your lessons" /> : q.isPending ? <Loading label="Loading your lessons" /> : q.isError ? <Card><Text>Couldn&apos;t load your lessons. Pull to try again.</Text></Card> : <>
        <LinkWithCoach onLinked={() => void q.refetch()} />
        <PlayerRequests data={requests.data} sportName={sport} />
        {left ? <Text accessibilityRole="alert" style={{ color: left.ok ? color.cedar : color.danger }} testID="my-lesson-left">{left.text}</Text> : null}
        <SectionTitle>Upcoming</SectionTitle>
        {(() => { const z = ahead.length ? zoneNote(TZ, deviceTimeZone(), Date.now()) : null; return z ? <Text variant="caption" testID="zone-note">{z}</Text> : null; })()}
        {ahead.length ? ahead.map(row) : (
          // 20 Dec: there is no "Coaches" tab; the way in is Home → Find a coach, offered here as a button
          <Card>
            <Text variant="secondary" testID="my-lessons-none">No lessons ahead. Your coach adds your lessons here.</Text>
            <Button label="Find a coach" variant="quiet" onPress={() => router.push("/coaches")} testID="my-lessons-find-coach" />
          </Card>
        )}
        {before.length ? <><SectionTitle>Past</SectionTitle>{before.slice(0, 30).map(row)}</> : null}
      </>}
    </ScrollView>
    </KeyboardAware>
  );
}

/** 18 Dec (WS1, s12): the code a coach gives (10 characters, 72 h) links this account to their client record. */
function LinkWithCoach({ onLinked }: { onLinked: () => void }) {
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const clean = code.replace(/\s/g, "").toUpperCase();
  const send = async () => {
    if (!LINK_CODE.test(clean)) { setOut({ ok: false, text: "The code has 10 letters and digits. Check it and try again." }); return; }
    setBusy(true); setOut(null);
    try {
      const r = await acceptLink(clean);
      if (r.ok) { setOut({ ok: true, text: `Linked with ${r.value.coach}. Your lessons with them appear here.` }); setCode(""); onLinked(); void qc.invalidateQueries({ queryKey: lessonChatsKey }); }
      else setOut({ ok: false, text: r.text });
    } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text variant="label">Link with your coach</Text>
      <View style={{ gap: 6 }}>
        <Field label="Code from your coach" value={code} onChangeText={(t) => { setCode(t); setOut(null); }} autoCapitalize="characters" autoCorrect={false} maxLength={14} testID="link-code" />
        {out ? <Text accessibilityRole={out.ok ? undefined : "alert"} style={{ color: out.ok ? color.cedarDeep : color.danger }} testID="link-out">{out.text}</Text> : null}
        <Button variant="secondary" label="Link" busy={busy} disabled={!clean} onPress={() => void send()} testID="link-send" />
      </View>
    </Card>
  );
}

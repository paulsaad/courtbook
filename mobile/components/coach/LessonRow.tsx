import { DISPLAY_LOCALE } from "../../lib/i18n";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { hhmm } from "@shared/time";
import { Text } from "../Text";
import { owed, usd, type Lesson } from "../../lib/coach/contract";
import { useSportName } from "../../lib/sportNames";
import { color, radius, space } from "../../lib/theme";

export const TZ = "Asia/Beirut";
/** One lesson in a list: time, type, who, where, and what is still unpaid (the server's figures). */
export function LessonRow({ l, showDate = false }: { l: Lesson; showDate?: boolean }) {
  const sport = useSportName();
  const end = new Date(new Date(l.start).getTime() + l.minutes * 60_000);
  const due = l.participants.reduce((a, p) => a + owed(p), 0);
  const unpaid = l.participants.filter((p) => owed(p) > 0).length;
  const who = l.kind === "group" ? `Group ${l.participants.length}/${l.capacity ?? "?"}` : (l.participants[0]?.name ?? "No client yet");
  const cancelled = l.status === "cancelled";
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/coach-lesson/[id]", params: { id: l.id } })} testID={`lesson-${l.id}`}
      accessibilityLabel={`${cancelled ? "Cancelled. " : ""}${hhmm(l.start, TZ)} to ${hhmm(end, TZ)}, ${sport(l.sport)}, ${who}${due ? `, ${usd(due)} unpaid` : ""}`}
      style={({ pressed }) => ({ flexDirection: "row", gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: color.card, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ width: 64 }}>
        {showDate ? <Text variant="caption">{new Date(l.start).toLocaleDateString(DISPLAY_LOCALE, { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })}</Text> : null}
        <Text variant="label">{hhmm(l.start, TZ)}</Text>
        <Text variant="caption">{hhmm(end, TZ)}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={cancelled ? { textDecorationLine: "line-through", color: color.muted } : undefined}>{sport(l.sport)} · {who}</Text>
        <Text variant="caption">{l.place_name ?? l.place_text ?? "Place not set"}</Text>
        {cancelled ? <Text variant="caption" style={{ color: color.danger }}>Cancelled</Text>
          : due ? <Text variant="caption" style={{ color: color.danger }} testID={`lesson-unpaid-${l.id}`}>{usd(due)} unpaid{l.kind === "group" ? ` (${unpaid})` : ""}</Text> : null}
      </View>
    </Pressable>
  );
}

/** 18 Dec (WS4): offline before the first answer (React Query pauses the read): say so, never an endless spinner. */
export const offline = (q: { isPending: boolean; fetchStatus: string }) => q.isPending && q.fetchStatus === "paused";
export function Offline({ what }: { what: string }) {
  return <Text variant="secondary" testID="coach-offline">{`You're offline. ${what} load when you're back online.`}</Text>;
}

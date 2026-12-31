import { tr } from "../lib/i18n";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { useSession } from "../lib/session";
import { readMyApplication, readMyCoach, STATUS_TEXT } from "../lib/coach/contract";
import { color, radius, space, TOUCH } from "../lib/theme";

/**
 * Profile's way into coaching (18 Dec; one account, several roles): the workspace for an approved coach, the application's
 * state while it is open, otherwise "Become a coach". Hidden while the server has no coaching yet (the read fails).
 * And "My lessons" for any player who has lessons with a coach.
 */
export function CoachEntry({ workspaceOnly = false }: { workspaceOnly?: boolean } = {}) {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.session.user.id : null;
  const coach = useQuery({ queryKey: ["my-coach", uid ?? ""], enabled: !!uid, retry: false, queryFn: async () => { const r = await readMyCoach(); if (!r.ok) throw new Error(r.text); return r.value; } });
  const app = useQuery({ queryKey: ["coach-application", uid ?? ""], enabled: !!uid, retry: false, queryFn: async () => { const r = await readMyApplication(); if (!r.ok) throw new Error(r.text); return r.value; } });
  if (!uid || coach.isError || app.isError || coach.isPending || app.isPending) return null;
  const approved = !!coach.data && coach.data.status !== "blocked";
  // UX simplification (26 Dec): Profile itself shows only an approved coach's workspace; the rest is in Club & coaching
  if (workspaceOnly && !approved) return null;
  const a = app.data;
  const label = approved ? "Coach workspace" : a && a.status !== "withdrawn" ? "Coach application" : "Become a coach";
  const sub = approved ? (coach.data!.listed ? "Today, calendar, clients, money" : "Your listing is paused")
    : a && a.status !== "withdrawn" ? STATUS_TEXT[a.status].label : "Coach independently; players find you directly";
  return (
    <View style={{ gap: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${sub}`} testID="profile-coach"
        onPress={() => router.push(approved ? "/coach-ws/today" : "/register-coach")} style={({ pressed }) => [s.row, pressed && { opacity: 0.85 }]}>
        <Icon name="coach" color={color.cedar} />
        <View style={{ flex: 1 }}><Text variant="strong">{label}</Text><Text variant="caption">{sub}</Text></View>
        <Icon name="chevronRight" color={color.muted} />
      </Pressable>
      {workspaceOnly ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={tr("My lessons. Lessons a coach added for you")} testID="profile-my-lessons"
          onPress={() => router.push("/my-lessons")} style={({ pressed }) => [s.row, pressed && { opacity: 0.85 }]}>
          <Icon name="calendar" color={color.cedar} />
          <View style={{ flex: 1 }}><Text variant="strong">My lessons</Text></View>
          <Icon name="chevronRight" color={color.muted} />
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 12, padding: space.lg, borderRadius: radius.md, backgroundColor: color.card, borderWidth: 1, borderColor: color.line2 },
});

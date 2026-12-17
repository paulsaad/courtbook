import { Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../Text";
import { Icon } from "../Icon";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { serverSource, type RpcClient } from "../../lib/desk/source";
import { TEST_BUILD } from "../../lib/testBuild";
import { sampleText } from "../../lib/desk/sampleBundle";
import { color, radius, space, TOUCH } from "../../lib/theme";

/**
 * The way into club mode, on Profile. Shown only when the server lists at least one club this account works at
 * (my_club_memberships), so an ordinary player never sees it; in test builds a second line opens the labelled sample
 * club. Reading the list here is a hint for showing the entry only: club mode reads it again when opened.
 * 17 Dec (acceptance): an owner approved a moment ago must find the entry at once. Read again every time Profile is
 * shown (not only every 5 minutes), named after the club when there is one, and placed at the top of Profile.
 */
export function ClubEntry() {
  const session = useSession();
  const id = session.status === "signed-in" ? session.session.user.id : null;
  const q = useQuery({
    queryKey: ["desk", id, "server", "entry"], enabled: !!id, staleTime: 0,
    queryFn: () => serverSource(supabase as unknown as RpcClient).memberships(),
  });
  const { refetch } = q;
  useFocusEffect(useCallback(() => { if (id) void refetch(); }, [id, refetch]));
  const clubs = q.data?.kind === "ok" ? q.data.value : [];
  const n = clubs.length;
  const one = n === 1 ? clubs[0] : null;
  const sample = TEST_BUILD && sampleText ? sampleText : null;   // never in a release bundle (lib/desk/sampleBundle.ts)
  if (n === 0 && !sample) return null;
  return (
    <View style={{ gap: space.sm }}>
      {n > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel={one ? `Open ${one.name}, your club workspace` : `Club workspace, ${n} clubs`}
          onPress={() => router.push(one ? { pathname: "/desk", params: { club: one.slug } } : "/desk")} style={({ pressed }) => [st.row, pressed && { opacity: 0.85 }]} testID="profile-club-workspace">
          <Icon name="court" color={color.onDark} />
          <View style={{ flex: 1 }}>
            <Text variant="strong" style={{ color: color.onDark }}>{one ? `Open ${one.name}` : "Club workspace"}</Text>
            <Text variant="caption" style={{ color: color.onDarkMuted }}>{one ? "Your club workspace: set-up, calendar, walk-ins" : `${n} clubs: set-up, calendar, walk-ins`}</Text>
          </View>
          <Icon name="chevronRight" color={color.onDark} />
        </Pressable>
      ) : null}
      {sample ? (
        <Pressable accessibilityRole="button" accessibilityLabel={sample.entryA11y} onPress={() => router.push("/desk")} style={({ pressed }) => [st.sample, pressed && { opacity: 0.85 }]} testID="profile-club-sample">
          <Icon name="info" color={color.warnInk} />
          <Text variant="label" style={{ flex: 1, color: color.warnInk }}>{sample.entry}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, padding: space.lg, borderRadius: radius.md, backgroundColor: color.night },
  sample: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH, paddingHorizontal: space.lg, borderRadius: radius.md, backgroundColor: color.warnSoft, borderWidth: 1, borderColor: color.warnInk },
});

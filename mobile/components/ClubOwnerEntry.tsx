import { tr } from "../lib/i18n";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { useSession } from "../lib/session";
import { STATUS_TEXT, useMyApplications } from "../lib/clubApplications";
import { color, font, radius, space, TOUCH } from "../lib/theme";

/**
 * Profile's way to register a club and follow applications (16 Dec). It never opens club mode: that entry
 * (ClubEntry) appears only when the server lists a membership. Hidden while the server has no registration (0151).
 */
/** brief (onboarding, Paul A16): no explanation line when there is nothing to report; statuses still shown. */
export function ClubOwnerEntry({ brief = false }: { brief?: boolean } = {}) {
  const session = useSession();
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const apps = useMyApplications(userId);
  if (!userId || apps.data?.kind !== "ok") return null;
  const list = apps.data.value;
  const open = list.find((a) => a.status === "draft" || a.status === "submitted" || a.status === "changes_requested")
    // 17 Dec (acceptance): a recent approval is named too, with the way in (the workspace entry above opens it)
    ?? list.find((a) => a.status === "approved" && a.decided_at && Date.now() - Date.parse(a.decided_at) < 14 * 86_400_000);
  const label = list.length === 0 ? "Register a club" : "Club applications";
  const sub = list.length === 0 ? "Own or run a club? Apply to manage it on MatchSlot"
    : open?.status === "approved" ? `${open.club_name ?? "Your club"} is approved. Open it from your club workspace.`
    : open ? `${open.club_name ?? tr("Unnamed club")}: ${tr(STATUS_TEXT[open.status].label)}` : "Register another club, or see past applications";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${sub}`} testID="profile-club-owner"
      onPress={() => router.push(list.length === 0 ? "/register-club" : "/club-applications")} style={({ pressed }) => [s.row, brief && { minHeight: TOUCH + 20 }, pressed && { opacity: 0.85 }]}>
      {brief ? <View style={s.icon}><Icon name="court" size={20} color={color.cedar} /></View> : <Icon name="court" color={color.cedar} />}
      <View style={{ flex: 1, gap: 2 }}><Text variant="strong" style={brief ? { fontSize: 16, fontFamily: font.semibold } : undefined}>{label}</Text>{brief && !open ? null : <Text variant="caption">{sub}</Text>}</View>
      <Icon name="chevronRight" color={color.muted} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  icon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center" },   // as the onboarding rows
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 12, padding: space.lg, borderRadius: radius.md, backgroundColor: color.card, borderWidth: 1, borderColor: color.line2 },
});

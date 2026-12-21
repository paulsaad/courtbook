import { tr } from "../lib/i18n";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { coachesAt, useCoaches } from "../lib/coaches";
import { color, font, radius, space, TOUCH, elevation } from "../lib/theme";

/**
 * On a club's Info tab: "Coaches at this club" when the club has approved coaches (signed-in players only, as the
 * directory). Nothing is shown while loading, on a failed read or when the club has none — the club's own information
 * above stays the page, and the full directory is one tap away from Home.
 */
export function ClubCoachesLink({ clubId, signedIn }: { clubId: string; signedIn: boolean }) {
  const q = useCoaches({ signedIn });
  const n = coachesAt(q.data, clubId).length;
  if (!signedIn || n === 0) return null;
  const label = n === 1 ? "1 coach" : `${n} coaches`;
  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Coaches at this club, ${label}`} accessibilityHint={tr("Opens the club's coaches")}
                 onPress={() => router.push({ pathname: "/coaches", params: { club: clubId } })}
                 style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} testID="club-coaches">
        <View style={styles.icon}><Icon name="coach" size={20} color={color.cedarDeep} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>Coaches at this club</Text>
          <Text variant="caption">{label}</Text>
        </View>
        <Icon name="chevronRight" size={20} color={color.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.lg, paddingTop: space.md },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.cedarSoft },
  title: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
});

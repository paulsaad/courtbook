import { View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../Text";
import { Button } from "../Button";
import { Card } from "./ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { onboardingLines, setupSummary, STATE_WORDS } from "../../lib/desk/setup";
import { space } from "../../lib/theme";

/**
 * Owner onboarding (16 Dec): a club that is not yet visible to players opens on its setup, not on an empty dashboard.
 * Managers and owners only; the server's onboarding state and checklist (0148), the same query as Club settings.
 * Nothing is decided here: the checklist and MatchSlot's approval and publication stay on the server.
 */
export function SetupCard() {
  const d = useDesk();
  const club = d.club!;
  const manager = offers(club.rank, "settings_edit");   // managers and owners
  const onb = useQuery({ queryKey: deskKey(d, "onboarding"), enabled: manager, queryFn: () => d.source.onboarding(club.club_id) });
  if (!manager || onb.data?.kind !== "ok" || onb.data.value.length === 0) return null;
  const state = onb.data.value[0].state as string;
  if (state === "published") return null;
  const sm = setupSummary(onboardingLines(onb.data.value));
  return (
    <Card>
      <View style={{ gap: space.sm, padding: space.lg }} testID="setup-card">
        <Text variant="strong" accessibilityRole="header">Set up your club</Text>
        <Text>{STATE_WORDS[state] ?? state}</Text>
        <Text variant="caption" testID="setup-card-count">
          {sm.missing.length ? `${sm.missing.length} required item${sm.missing.length > 1 ? "s" : ""} to do · ${sm.done} done` : `Every required item is in place · ${sm.done} done`}
        </Text>
        {sm.missing[0]?.route ? (
          <Button label={`Next: ${sm.missing[0].label}`} onPress={() => router.push(sm.missing[0].route as never)} testID="setup-card-next" />
        ) : null}
        {!sm.missing.length && (state === "approved" || state === "unpublished") && club.rank === "owner"
          ? <Text variant="caption" testID="setup-card-publish">Approved by MatchSlot: publish it from the checklist.</Text> : null}
        <Button label="Open the setup checklist" variant="secondary" onPress={() => router.push("/desk/settings")} testID="setup-card-open" />
      </View>
    </Card>
  );
}

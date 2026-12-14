import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../components/Text";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { Empty, ErrorState, Loading } from "../components/StateView";
import { areaKey, MAX_AREAS, sameArea, type PlayingArea } from "@shared/places";
import { useAreaList } from "../lib/clubDirectory";
import { usePlayingPrefs, useSaveAreas } from "../lib/playing";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { color, font, radius, space, elevation } from "../lib/theme";
import { useAccountKey } from "../lib/accountKey";

/**
 * Where I play (0088): the player's areas — governorate, optionally a district, optionally a town — in their order,
 * kept on the account so they are the same on every device. Up to 10. Saving also answers the first-use question.
 */
type Step = { gov: string | null; district: string | null };

// The content belongs to one account: another account signing in over this screen gets a fresh one (lib/accountKey.ts).
export default function Areas() {
  return <AreasScreen key={useAccountKey()} />;
}

function AreasScreen() {
  const session = useSession();
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const prefs = usePlayingPrefs(userId);
  const save = useSaveAreas(userId);
  const govs = useAreaList();
  const [step, setStep] = useState<Step | null>(null);
  const towns = useQuery({
    queryKey: ["towns", step?.district ?? ""], enabled: !!step?.district, staleTime: 24 * 3_600_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("towns").select("id, name_en").eq("district_code", step!.district!).order("name_en");
      if (error) throw error;
      return (data ?? []) as { id: string; name_en: string }[];
    },
  });

  if (!userId) return <Empty title="Sign in to save your areas" body="Your areas are kept on your account, so they follow you to every device." />;
  // Offline before the first answer: React Query pauses the read and resumes it on reconnect (as #142).
  if ((prefs.isPending && prefs.fetchStatus === "paused") || (govs.isPending && govs.fetchStatus === "paused")) return <Empty title="You're offline" body="Connect to the internet to see your areas." />;
  if (prefs.isPending || govs.isPending) return <Loading label="Loading your areas" />;
  // Only a first load that failed is the error page; a refresh that fails keeps the saved areas (React Query keeps the
  // data) and their Remove buttons, as Bookings does (#144; overnight report Finding 5).
  if (prefs.isError && !prefs.data) return <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />;
  if (!prefs.data) return <Empty title="Not available yet" body="Saving areas isn't available on this server yet." />;
  const areas = prefs.data.areas;
  const g = govs.data?.find((x) => x.code === step?.gov);

  const commit = async (next: PlayingArea[]) => {
    try { await save.mutateAsync(next); setStep(null); }
    catch (e) {
      const why = (e as Error).message;
      // No answer: the list may have been saved (the screen re-reads it), so don't say "Not saved" (2 Dec).
      if (why === "network") Alert.alert("Not confirmed", "We couldn't confirm your areas were saved. Check your connection and try again.");
      else Alert.alert("Not saved", why === "too_many_areas" ? `You can keep up to ${MAX_AREAS} areas.` : "Couldn't save your areas. Try again.");
    }
  };
  const add = (a: PlayingArea) => (areas.some((x) => sameArea(x, a)) ? setStep(null) : void commit([...areas, a]));
  const row = (label: string, onPress: () => void, testID?: string, chevron = true) => (
    <Pressable key={testID ?? label} accessibilityRole="button" onPress={onPress} style={styles.row} testID={testID} disabled={save.isPending}>
      <Text style={styles.rowText}>{label}</Text>
      {chevron ? <Icon name="chevronRight" size={20} color={color.muted} /> : null}
    </Pressable>
  );

  /** A line in the picker for a list that is not there (offline or failed), with Try again when a retry can help. */
  const note = (text: string, onRetry: (() => void) | null, testID: string) => (
    <View key={testID} style={styles.row} testID={testID}>
      <Text variant="secondary" style={{ flex: 1 }} accessibilityLiveRegion="polite">{text}</Text>
      {onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.remove} testID={`${testID}-retry`}>
          <Text style={styles.removeText}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingBottom: 40 }]}>
      <Text variant="secondary">Your areas are one tap away on Courts, on every device.</Text>
      {areas.length === 0 ? <Text>No areas yet.</Text> : (
        <View style={styles.list}>
          {areas.map((a) => (
            <View key={areaKey(a)} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowText}>{a.label ?? a.governorate}</Text>
                {a.within ? <Text variant="secondary">{a.within}</Text> : null}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${a.label ?? a.governorate}`} onPress={() => void commit(areas.filter((x) => !sameArea(x, a)))}
                style={styles.remove} disabled={save.isPending} testID={`remove-${areaKey(a)}`}>
                <Text style={styles.removeText}>Remove</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {areas.length >= MAX_AREAS ? <Text variant="secondary">You can keep up to {MAX_AREAS} areas.</Text>
        : step === null ? <Button label="Add an area" variant="secondary" onPress={() => setStep({ gov: null, district: null })} testID="areas-add" />
        : (
          <View style={styles.list} testID="areas-picker">
            {/* the governorates failed to load: say so, not an empty picker (#145 review); saved areas stay above */}
            {!g && govs.isError && !govs.data ? note("Couldn't load the areas.", () => void govs.refetch(), "govs-error") : null}
            {!g && (govs.data ?? []).map((x) => row(x.name_en, () => setStep({ gov: x.code, district: null }), `gov-${x.code}`))}
            {g && !step?.district && (
              <>
                {row(`All of ${g.name_en}`, () => add({ governorate: g.code, district: null, town: null, label: g.name_en }), `all-${g.code}`, false)}
                {g.districts.map((d) => row(d.name_en, () => setStep({ gov: g.code, district: d.code }), `district-${d.code}`))}
              </>
            )}
            {g && step?.district && (
              <>
                {row(`The whole of ${g.districts.find((d) => d.code === step.district)?.name_en ?? "this district"}`,
                  () => add({ governorate: g.code, district: step.district, town: null, label: g.districts.find((d) => d.code === step.district)?.name_en }), `whole-${step.district}`, false)}
                {/* the whole district (above) stays available whatever happens to the towns (#145 review) */}
                {towns.isPending && towns.fetchStatus === "paused" ? note("You're offline. Towns show when you're back online.", null, "towns-offline")
                  : towns.isPending ? <Loading label="Loading towns" />
                  : towns.isError && !towns.data ? note("Couldn't load the towns.", () => void towns.refetch(), "towns-error")
                  : (towns.data ?? []).map((t) =>
                    row(t.name_en, () => add({ governorate: g.code, district: step.district, town: t.id, label: t.name_en }), `town-${t.id}`, false))}
              </>
            )}
            <Button label="Cancel" variant="quiet" onPress={() => setStep(null)} />
          </View>
        )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, gap: space.lg, paddingBottom: 40 },
  list: { backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, overflow: "hidden", ...elevation.card },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.line },
  rowText: { flex: 1, fontFamily: font.regular, fontSize: 16, color: color.ink },
  remove: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: space.sm },
  removeText: { fontFamily: font.semibold, fontSize: 15, color: color.cedar },
});

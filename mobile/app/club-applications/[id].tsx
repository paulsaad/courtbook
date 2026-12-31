import { ltr, trList } from "../../lib/i18n";
import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Text, AlertText } from "../../components/Text";
import { Button } from "../../components/Button";
import { SignInPrompt } from "../../components/SignInPrompt";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { useSession } from "../../lib/session";
import { useCourtSports } from "../../lib/sports";
import { ApplicationError, statusBody, METHOD_TEXT, MISSING_TEXT, RELATIONSHIP_TEXT, STATUS_TEXT, useApplicationMutations, useMyApplications, type ClubApplication } from "../../lib/clubApplications";
import { color, font, MAX_FONT_SCALE, radius, space } from "../../lib/theme";

/**
 * One application: its status, MatchSlot's message, and the review before sending (16 Dec). Every action is the
 * server's: submit, withdraw. An approved application leads to club mode, which opens only from the server's
 * membership list.
 */
export default function ApplicationScreen() {
  const session = useSession();
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const apps = useMyApplications(userId);
  // 17 Dec (Paul): a decision notice carries the application's id. Opened from it, an application that the server
  // says is approved, with its club, goes on to that club's workspace (club mode re-checks the membership)
  const found = apps.data?.kind === "ok" ? apps.data.value.find((x) => x.id === id) : undefined;
  const workspace = from === "notice" && found?.status === "approved" && found.club_slug ? found.club_slug : null;
  useEffect(() => { if (workspace) router.replace({ pathname: "/desk", params: { club: workspace } }); }, [workspace]);
  if (session.status === "loading") return <Loading label="Checking sign-in" />;
  if (!userId) return <SignInPrompt title="Your club application" body="Sign in to see this application." />;
  if (apps.isPending || workspace) return <Loading label="Loading" />;
  if (apps.isError && !apps.data) return <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />;
  if (apps.data?.kind === "unavailable") return <Empty title="Not available yet" body="Club registration isn't available on this server yet." />;
  const a = found;
  if (!a) return <Empty title="Application not found" body="It may have been withdrawn on another device." />;
  return <Details key={`${a.id}:${a.revision}:${a.status}`} userId={userId} a={a} />;
}

function Details({ userId, a }: { userId: string; a: ClubApplication }) {
  const sports = useCourtSports();   // A13: only activities played on courts
  const m = useApplicationMutations(userId);
  const [problem, setProblem] = useState<string | null>(null);
  const st = STATUS_TEXT[a.status];
  const sportNames = a.sports.map((c) => sports.find((x) => x.code === c)?.name ?? c).join(", ");
  const run = async (f: () => Promise<unknown>) => {
    setProblem(null);
    try { await f(); } catch (e) { setProblem(e instanceof ApplicationError ? e.message : "Couldn't send. Check your connection and try again."); }
  };
  const canSubmit = a.status === "draft" || a.status === "changes_requested";
  const canWithdraw = a.status === "draft" || a.status === "submitted" || a.status === "changes_requested";
  return (
    <ScrollView contentContainerStyle={s.content} testID="application">
      <View style={s.status} accessible accessibilityLabel={`Status: ${st.label}. ${statusBody(a)}`} testID="app-status">
        <Text style={s.statusLabel}>{st.label}</Text>
        <Text style={s.muted}>{statusBody(a)}</Text>
      </View>
      {a.decision_reason ? (
        <View style={s.note} testID="app-review-note"><Text variant="strong">Message from MatchSlot</Text><Text noTranslate>{a.decision_reason}</Text></View>
      ) : null}
      {a.verification_method === "official_page_code" && a.verification_code && (a.editable || a.status === "submitted") ? (
        <View style={s.note} testID="app-code"><Text variant="strong">{`Your code: ${a.verification_code}`}</Text>
          <Text>Post this code on the club's official page (a post or the page's description). MatchSlot checks it there to confirm the club is yours.</Text></View>
      ) : null}

      <View style={s.card}>
        {a.kind === "claim" ? <Item k="Claiming" v={a.club_name ?? "An existing club"} /> : <Item k="Club" v={a.club_name} />}
        <Item k="Sports" v={sportNames || null} optional={a.kind === "claim"} />
        <Item k="Description" v={a.description} optional />
        <Item k="Town" v={a.town_name} optional={!!a.address || a.kind === "claim"} />
        <Item k="Address" v={a.address} optional={!!a.town_id || a.kind === "claim"} />
        <Item k="Map point" v={a.lat != null ? `${a.lat}, ${a.lng}` : null} optional />
        <Item k="Club phone" v={ltr(a.phone)} optional={a.kind === "claim"} />
        <Item k="E-mail" v={ltr(a.email)} optional />
        <Item k="Website" v={ltr(a.website)} optional />
        <Item k="Social page" v={a.social} optional />
        <Item k="Your name" v={a.applicant_name} />
        <Item k="Your phone" v={ltr(a.applicant_phone)} />
        <Item k="Your role" v={a.relationship ? RELATIONSHIP_TEXT[a.relationship] : null} />
        <Item k="How to confirm" v={a.verification_method ? METHOD_TEXT[a.verification_method].label : null} optional />
        <Item k="Details" v={a.evidence} optional />
        <Item k="Declaration" v={a.declared ? "Given" : "Not given yet"} />
      </View>

      {canSubmit && a.missing.length ? (
        <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ color: color.danger }} testID="app-missing">
          Still needed: {trList(a.missing.map((x) => MISSING_TEXT[x]), ", ")}.
        </AlertText>
      ) : null}
      {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ color: color.danger }} accessibilityRole="alert">{problem}</AlertText> : null}

      <View style={s.actions}>
        {a.status === "approved" ? <Button label="Open your club workspace" onPress={() => router.push(a.club_slug ? { pathname: "/desk", params: { club: a.club_slug } } : "/desk")} testID="app-setup" /> : null}
        {canSubmit ? <Button label="Send for review" busy={m.submit.isPending} disabled={a.missing.length > 0}
          onPress={() => void run(() => m.submit.mutateAsync({ id: a.id, revision: a.revision }))} testID="app-submit" /> : null}
        {a.editable ? <Button label="Edit" variant="secondary" onPress={() => router.push(`/register-club?id=${a.id}`)} testID="app-edit" /> : null}
        {canWithdraw ? <Button label="Withdraw application" variant="quiet" busy={m.withdraw.isPending}
          onPress={() => Alert.alert("Withdraw this application?", "MatchSlot will stop reviewing it. You can start a new one later.", [
            { text: "Keep it", style: "cancel" },
            { text: "Withdraw", style: "destructive", onPress: () => void run(() => m.withdraw.mutateAsync(a.id)) },
          ])} testID="app-withdraw" /> : null}
      </View>
    </ScrollView>
  );
}

function Item({ k, v, optional }: { k: string; v: string | null; optional?: boolean }) {
  return (
    <View style={s.item} accessible accessibilityLabel={`${k}: ${v ?? (optional ? "not given" : "missing")}`}>
      <Text variant="caption" style={{ width: 120 }}>{k}</Text>
      <Text style={[{ flex: 1 }, !v && { color: optional ? color.muted : color.danger }]}>{v ?? (optional ? "Not given" : "Missing")}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  content: { padding: space.xl, gap: space.lg, paddingBottom: space.xxxl * 2 },
  status: { gap: space.xs, padding: space.lg, borderRadius: radius.card, backgroundColor: color.card },
  statusLabel: { fontFamily: font.semibold, fontSize: 20, color: color.ink },
  muted: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: color.muted },
  note: { gap: space.xs, padding: space.lg, borderRadius: radius.card, backgroundColor: color.warnSoft },
  card: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: color.card },
  item: { flexDirection: "row", gap: space.md },
  actions: { gap: space.md },
});

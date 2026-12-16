import { useState } from "react";
import { ClubReadFailed } from "../../components/desk/ClubReadFailed";
import { Linking, ScrollView, View } from "react-native";
import { Button } from "../../components/Button";
import { useRouter } from "expo-router";
import { requireClub } from "../../components/desk/RequireClub";
import { useQuery } from "@tanstack/react-query";
import { AlertText, Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { Card, NotYet, Row, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { NO_OWNER_TEXT, onboardingLines, setupStatus, setupSummary, websiteFor } from "../../lib/desk/setup";
import { useSportName } from "../../lib/sportNames";
import { space } from "../../lib/theme";

/**
 * Club settings on the phone: everything readable by every rank; edits stay on the website until Main's C1 moves
 * courts and prices behind database functions (D6). The phone never writes these tables directly.
 */
function Settings() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const sportName = useSportName();
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const manager = offers(club.rank, "settings_edit");
  const [showRec, setShowRec] = useState(false);
  // WS11: the club's onboarding as the server derives it (draft 0153); approval and publication are MatchSlot's
  const onb = useQuery({ queryKey: deskKey(d, "onboarding"), enabled: manager, queryFn: () => d.source.onboarding(club.club_id) });
  if (info.isLoading) return <Loading />;
  if (info.data?.kind !== "ok") return <ClubReadFailed message={info.data?.kind === "error" ? info.data.message : undefined} onRetry={() => void info.refetch()} />;
  const { club: c, courts } = info.data.value;
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-settings">
      {d.useSample ? <SampleBanner /> : null}
      {offers(club.rank, "settings_edit") ? <NotYet title="Courts and prices: on the website for now" body="Hours, special days and recurring closures can be changed here (Hours & closures). Courts, prices and photos are changed on the website." /> : null}
      {manager ? (
        <>
          <SectionTitle>Setup</SectionTitle>
          {onb.isLoading ? <Loading label="Checking the setup" /> : onb.data?.kind === "ok" && onb.data.value.length ? (() => {
            const sm = setupSummary(onboardingLines(onb.data.value));
            const web = websiteFor(club.slug, "setup");
            const row = (l: (typeof sm.missing)[number], i: number, a: unknown[]) => (
              <Row key={l.key} last={i === a.length - 1} testID={`setup-${l.key}`} label={`${l.required ? "✕" : "–"} ${l.label}`}
                detail={[l.detail, l.where === "phone" ? "change it in Hours & closures" : "change it on the website"].filter(Boolean).join(" · ")}
                onPress={l.where === "phone" ? () => router.push("/desk/hours") : undefined} />
            );
            return (
              <>
                <Card>
                  {(() => {
                    const st = setupStatus(onb.data.value[0].state, sm.missing.length, sm.done);
                    return (
                      <>
                        <Text variant="strong" testID="setup-visible">{st.visible}</Text>
                        <Text testID="setup-approval">{st.approval}</Text>
                        <Text testID="setup-complete">{st.setup}</Text>
                        {st.warning ? <AlertText testID="setup-warning">{st.warning}</AlertText> : null}
                      </>
                    );
                  })()}
                  <Text variant="caption">MatchSlot approves a club and makes it visible once everything required is in place. The phone shows the checklist; changes are made on the website.</Text>
                  {web ? <Button variant="secondary" label="Open club setup on the website" onPress={() => void Linking.openURL(web)} testID="setup-website" /> : null}
                </Card>
                {onb.data.value.some((r) => r.item === "owner" && !r.ok && r.required) ? <NotYet title="No owner yet" body={NO_OWNER_TEXT} /> : null}
                {sm.missing.length ? <Card style={{ padding: 0 }}>{sm.missing.map(row)}</Card> : null}
                {sm.recommended.length ? (showRec ? <><Text variant="label">Recommended</Text><Card style={{ padding: 0 }}>{sm.recommended.map(row)}</Card></>
                  : <Button variant="quiet" label={`Show ${sm.recommended.length} recommended item${sm.recommended.length > 1 ? "s" : ""}`} onPress={() => setShowRec(true)} />) : null}
              </>
            );
          })() : <Text variant="secondary">{onb.data?.kind === "unavailable" ? "The setup checklist isn't available on this server yet." : "Couldn't read the setup checklist. Pull down to try again."}</Text>}
        </>
      ) : null}
      <SectionTitle>Booking rules</SectionTitle>
      <Card style={{ padding: 0 }}>
        <Row label="Hours & closures" detail={offers(club.rank, "settings_edit") ? "Weekly hours, special days, recurring closures: view and change" : "Weekly hours, special days, recurring closures"} onPress={() => router.push("/desk/hours")} />
        <Row label="Time grid" detail={`${c.slot_minutes} minutes`} />
        <Row label="Booking length" detail={`${c.min_booking_minutes}–${c.max_booking_minutes} minutes`} />
        <Row label="Players can cancel" detail={`up to ${c.cancel_cutoff_hours} hours before`} />
        <Row label="Payment" detail={c.payment_mode === "at_desk" ? "Players pay at the club" : c.payment_mode === "fee_online" ? "Court at the club, booking fee in the app" : String(c.payment_mode)} last />
      </Card>
      <SectionTitle>{`Courts (${courts.length})`}</SectionTitle>
      <Card style={{ padding: 0 }}>
        {courts.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary">No courts yet. Add them on the website.</Text></View> :
          courts.map((k, i) => <Row key={k.id} label={k.name} detail={sportName(k.sport)} last={i === courts.length - 1} />)}
      </Card>
    </ScrollView>
  );
}

export default requireClub(Settings);

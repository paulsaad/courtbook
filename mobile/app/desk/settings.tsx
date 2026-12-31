import { tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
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
import { Field, Outcome } from "../../components/desk/form";
import { publishClub, type Done } from "../../lib/desk/manage";
import type { RpcClient } from "../../lib/desk/source";
import { supabase } from "../../lib/supabase";
import { ownerNotice, onboardingLines, setupStatus, setupSummary, websiteFor } from "../../lib/desk/setup";
import { PlayerPreview } from "../../components/desk/PlayerPreview";
import { useSportName } from "../../lib/sportNames";
import { space } from "../../lib/theme";

/**
 * Club settings on the phone: everything readable by every rank. Since 16 Dec (Paul's decision 3) managers and owners
 * change courts, prices, club information and booking rules here (Manage the club), through the website's own calls;
 * owners publish and hide an approved club. The database decides every change again.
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
  // WS11: what players will be offered (club_setup_preview, manager and owner, as the website), before and after publication
  const pv = useQuery({ queryKey: deskKey(d, "setup-preview"), enabled: manager, queryFn: () => d.source.setupPreview(club.club_id) });
  if (info.isLoading) return <Loading />;
  if (info.data?.kind !== "ok") return <ClubReadFailed read={info.data} onRetry={() => info.refetch()} />;
  const { club: c, courts } = info.data.value;
  return (
    <KeyboardAware>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-settings">
      {d.useSample ? <SampleBanner /> : null}
      {manager ? (
        <>
          <SectionTitle>Manage the club</SectionTitle>
          <Card style={{ padding: 0 }}>
            <Row label="Courts" detail="Add, rename, take out of service" onPress={() => router.push("/desk/courts")} testID="manage-courts" />
            <Row label="Prices" detail="Price per hour and busy-hour prices" onPress={() => router.push("/desk/prices")} testID="manage-prices" />
            <Row label="Club information" detail="Description, facilities, contact, map point, booking rules" onPress={() => router.push("/desk/club-info")} testID="manage-info" />
            <Row label="Hours & closures" detail="Weekly hours, special days, recurring closures" onPress={() => router.push("/desk/hours")} />
            <Row label="Coaches" detail="Approve, decline or remove coaches listed at the club" onPress={() => router.push("/desk/coaches")} testID="manage-coaches" last />
          </Card>
        </>
      ) : null}
      {manager ? (
        <>
          <SectionTitle>Setup</SectionTitle>
          {onb.isLoading ? <Loading label="Checking the setup" /> : onb.data?.kind === "ok" && onb.data.value.length ? (() => {
            const sm = setupSummary(onboardingLines(onb.data.value));
            const web = websiteFor(club.slug, "setup");
            const row = (l: (typeof sm.missing)[number], i: number, a: unknown[]) => (
              <Row key={l.key} last={i === a.length - 1} testID={`setup-${l.key}`} label={`${l.required ? "✕" : "–"} ${l.label}`}
                detail={[l.detail, l.route ? "tap to change it" : l.key === "owner" ? "assigned by MatchSlot" : l.key === "name" ? "changed by MatchSlot" : null].filter(Boolean).join(" · ")}
                onPress={l.route ? () => router.push(l.route as never) : undefined} />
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
                  <Text variant="caption">MatchSlot approves the club. Once everything required is in place, the owner publishes it here.</Text>
                  {club.rank === "owner" ? <Publish state={onb.data.value[0].state} missing={sm.missing.length} onDone={() => void onb.refetch()} /> : null}
                  {web ? <Button variant="quiet" label="Open club setup on the website" onPress={() => void Linking.openURL(web)} testID="setup-website" /> : null}
                </Card>
                {(() => { const n = ownerNotice(onb.data.value); return n ? <NotYet title={n.title} body={n.body} /> : null; })()}
                <PlayerPreview read={pv.data} loading={pv.isLoading} tz={c.timezone} />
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
        {courts.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary">{manager ? "No courts yet. Add them in Manage the club, Courts." : "No courts yet."}</Text></View> :
          courts.map((k, i) => <Row key={k.id} label={k.name} detail={sportName(k.sport)} last={i === courts.length - 1} />)}
      </Card>
    </ScrollView>
    </KeyboardAware>
  );
}

/**
 * Publish / hide (owner, 0150's club_set_published): offered once MatchSlot approved the club. The database checks every
 * required item again at that moment and says what is missing; hiding asks for a short reason and keeps bookings valid.
 */
function Publish({ state, missing, onDone }: { state: string; missing: number; onDone: () => void }) {
  const d = useDesk();
  const club = d.club!;
  const [reason, setReason] = useState("");
  const [hiding, setHiding] = useState(false);
  const [out, setOut] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const approved = state === "approved" || state === "unpublished";
  if (d.useSample || !(approved || state === "published")) return null;
  const go = async (published: boolean) => {
    setBusy(true);
    try {
      const r = await publishClub(supabase as unknown as RpcClient, club.club_id, published, published ? undefined : reason.trim());
      setOut(r);
      if (r.ok) { setHiding(false); setReason(""); onDone(); }
    } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: space.sm }} testID="publish">
      {approved ? (
        <>
          {missing ? <Text variant="caption">Complete the required items below, then publish.</Text> : null}
          <Button label="Publish: make the club visible to players" busy={busy} disabled={missing > 0} onPress={() => void go(true)} testID="publish-on" />
        </>
      ) : hiding ? (
        <>
          <Field label="Why are you hiding the club?" value={reason} onChangeText={setReason} maxLength={200} placeholder={tr("Closed for renovation")} testID="publish-reason" />
          <Button variant="secondary" label="Hide the club from players" busy={busy} disabled={reason.trim().length < 3} onPress={() => void go(false)} testID="publish-off" />
          <Text variant="caption">Bookings already made stay valid. You can publish again later.</Text>
        </>
      ) : <Button variant="secondary" label="Hide the club from players" onPress={() => setHiding(true)} testID="publish-hide" />}
      {out ? <Outcome done={out} testID="publish-outcome" /> : null}
    </View>
  );
}

export default requireClub(Settings);


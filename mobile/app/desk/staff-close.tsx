import { useState } from "react";
import { useFollowingDay } from "../../lib/days";
import { ScrollView, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { requireClub } from "../../components/desk/RequireClub";
import { Text } from "../../components/Text";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, SampleBanner, SectionTitle, usd } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { addDays, dayKey, dayLabel } from "../../lib/desk/format";
import { closeErrorText } from "../../lib/desk/staffClose";
import { color, space } from "../../lib/theme";

/**
 * Per-staff daily close (draft 0147): who took what on one club day, from the ledger and the drawers only. Every amount
 * is the server's; nothing is added up here, and the club-day reconciliation is the server's own check. A receptionist
 * gets their own row for today (the server decides who sees what).
 */
function StaffClose() {
  const d = useDesk();
  const club = d.club!;
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = info.data?.kind === "ok" ? info.data.value.club.timezone : "Asia/Beirut";
  const [day, setDay, today] = useFollowingDay(tz, null, true);   // date rollover: follows midnight (12 Dec)
  const rowsQ = useQuery({ queryKey: deskKey(d, "staff-close", day), queryFn: () => d.source.staffClose(club.club_id, day) });
  const checkQ = useQuery({ queryKey: deskKey(d, "staff-close-check", day), queryFn: () => d.source.staffCloseCheck(club.club_id, day) });
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, -i));
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-staff-close">
      {d.useSample ? <SampleBanner /> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {days.map((k, i) => <Chip key={k} label={i === 0 ? "Today" : i === 1 ? "Yesterday" : dayLabel(k)} selected={day === k} onPress={() => setDay(k)} role="radio" />)}
      </View>
      <Text variant="caption">Club day {dayLabel(day)} ({tz}). Amounts as recorded at the club; online payments are not here.</Text>
      {checkQ.data?.kind === "ok" ? (
        <Card><Text variant="strong" style={{ color: checkQ.data.value.reconciled ? color.cedarDeep : color.danger }} accessibilityRole={checkQ.data.value.reconciled ? undefined : "alert"}>
          {checkQ.data.value.reconciled ? "✓ The staff rows add up to the club's report for this day." : "! The staff rows do NOT add up to the club's report for this day. Tell the owner."}
        </Text></Card>
      ) : checkQ.data?.kind === "error" && !/forbidden/.test(checkQ.data.message) ? <Card><Text variant="secondary">Couldn't check the day against the club report.</Text></Card> : null}
      {rowsQ.isLoading ? <Loading label="Reading the day" /> : rowsQ.data?.kind === "unavailable" ? <Card><Text>Not available on this server yet.</Text></Card>
        : rowsQ.data?.kind === "error" ? <Card><Text>{closeErrorText(rowsQ.data.message)}</Text></Card>
        : rowsQ.data?.kind === "ok" && rowsQ.data.value.length === 0 ? <Card><Text variant="secondary">No money was recorded by anyone this day.</Text></Card>
        : rowsQ.data?.kind === "ok" ? rowsQ.data.value.map((r) => (
          <View key={r.profile_id ?? "none"} style={{ gap: space.xs }}>
            <SectionTitle>{`${r.name ?? "No recorded person"}${r.role ? ` · ${r.role}` : ""}${r.current_member ? "" : " · no longer at the club"}`}</SectionTitle>
            <Card>
              <Line k="Cash taken" v={usd(r.cash_cents)} />
              <Line k="Card taken" v={usd(r.card_cents)} />
              {r.voids_cents ? <Line k="Corrections (voids)" v={usd(r.voids_cents)} /> : null}
              {r.refunds_cents ? <Line k={`Refunds given${r.refunds_cash_cents ? ` (cash ${usd(r.refunds_cash_cents)})` : ""}`} v={usd(r.refunds_cents)} /> : null}
              {r.waivers_cents ? <Line k="Waived" v={usd(r.waivers_cents)} /> : null}
              {r.adjustments_cents ? <Line k="Adjustments" v={usd(r.adjustments_cents)} /> : null}
              <Line k="Entries" v={String(r.entries)} />
              <Line k={`Drawers${r.drawers_open ? ` (${r.drawers_open} still open)` : ""}`} v={String(r.drawers)} />
              {r.drawers ? <Line k="Starting float" v={usd(r.float_cents)} /> : null}
              {r.expected_cents !== null ? <Line k="Cash expected in the drawer" v={usd(r.expected_cents)} /> : null}
              {r.counted_cents !== null ? <Line k="Cash counted at close" v={usd(r.counted_cents)} /> : r.drawers_open ? <Line k="Cash counted" v="not closed yet" /> : null}
              {r.difference_cents !== null ? <Line k="Difference" v={`${r.difference_cents > 0 ? "+" : ""}${usd(r.difference_cents)}`} strong={r.difference_cents !== 0} /> : null}
              {r.difference_notes ? <Text variant="secondary">Explanation: {r.difference_notes}</Text> : null}
            </Card>
          </View>
        )) : null}
    </ScrollView>
  );
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, flexWrap: "wrap" }} accessible accessibilityLabel={`${k}: ${v}`}>
      <Text variant="body" style={{ flexShrink: 1 }}>{k}</Text><Text variant={strong ? "strong" : "body"} style={strong ? { color: color.danger } : undefined}>{v}</Text>
    </View>
  );
}

export default requireClub(StaffClose);

import { ScrollView, View } from "react-native";
import { requireClub } from "../../components/desk/RequireClub";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { Card, NotYet, SampleBanner, SectionTitle, Stat, usd } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { addDays, dayKey } from "../../lib/desk/format";
import type { Figure } from "../../lib/desk/types";
import { color, radius, space } from "../../lib/theme";

/**
 * Owner reports (B7): the server's figures only (Main's club_dashboard, 07-ANALYTICS.md). Court revenue (agreed price
 * of played bookings) and money received (the ledger) are separate lines and never merged; a figure the server cannot
 * compute says "Not available" with its reason, never 0. Charts are plain bars with their numbers written next to
 * them, readable on a phone and by a screen reader.
 */
const pct = (n: number) => `${n.toFixed(1)}%`;
const show = (f: Figure, fmt: (n: number) => string) => (f.value === null ? `n/a` : fmt(f.value));

function Reports() {
  const d = useDesk();
  const club = d.club!;
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = info.data?.kind === "ok" ? info.data.value.club.timezone : "Asia/Beirut";
  const today = dayKey(new Date(), tz);
  const q = useQuery({ queryKey: deskKey(d, "dashboard", today), enabled: offers(club.rank, "reports"), queryFn: () => d.source.dashboard(club.club_id, addDays(today, -6), today) });
  if (!offers(club.rank, "reports")) return <View style={{ padding: space.lg }}><Text>Reports are for the club's owner.</Text></View>;
  if (q.isLoading) return <Loading label="Reading the reports" />;
  if (q.data?.kind === "unavailable") return <View style={{ padding: space.lg }}><NotYet title="Reports not available yet" body="Reports come from the server's club report (Main's club_dashboard), not deployed. Nothing is estimated on the phone." /></View>;
  if (q.data?.kind !== "ok") return <View style={{ padding: space.lg }}><NotYet title="Couldn't read the reports" body="Check the connection and try again." /></View>;
  const r = q.data.value;
  const maxRev = Math.max(1, ...r.by_court.map((c) => c.revenue_cents.value ?? 0));
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-reports">
      {d.useSample ? <SampleBanner /> : null}
      <Text variant="heading">{r.period.label}</Text>
      <Text variant="caption">Club days {r.period.from} to {r.period.to}, {tz}. Figures from the server.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Stat label="Court revenue (played, agreed price)" figure={r.revenue_cents} format={usd} />
        <Stat label="Money received (recorded)" figure={r.received_cents} format={usd} />
        <Stat label="Not yet received" figure={r.outstanding_cents} format={usd} />
        <Stat label="Occupancy (played)" figure={r.occupancy_pct} format={pct} />
        <Stat label="Bookings" figure={r.bookings} />
        <Stat label="Cancellations" figure={r.cancellations} />
      </View>
      <Text variant="caption">Revenue is earned on the day played. Money received is what the desk recorded; it is never worked out from bookings.</Text>

      <SectionTitle>By court</SectionTitle>
      <Card style={{ padding: 0 }}>
        {r.by_court.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary">No courts yet.</Text></View> : r.by_court.map((c, i, a) => (
          <View key={c.court_id} style={{ padding: space.md, gap: 4, borderBottomWidth: i < a.length - 1 ? 1 : 0, borderBottomColor: color.line }} accessible
            accessibilityLabel={c.occupancy_pct.value === null ? `${c.name}: not available, ${(c.occupancy_pct as { reason: string }).reason}` :
              `${c.name}: occupancy ${pct(c.occupancy_pct.value)}, revenue ${show(c.revenue_cents, usd)}, ${show(c.per_played_hour_cents, usd)} per played hour, ${show(c.played_h, String)} hours played of ${show(c.open_h, String)} open, ${show(c.blocked_h, String)} closed`}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text variant="strong">{c.name}</Text>
              <Text variant="strong">{c.occupancy_pct.value === null ? "Not available" : pct(c.occupancy_pct.value)}</Text>
            </View>
            {c.occupancy_pct.value === null ? <Text variant="caption">{(c.occupancy_pct as { reason: string }).reason}</Text> : <>
              <View style={{ height: 10, backgroundColor: color.ground, borderRadius: radius.pill, overflow: "hidden" }}>
                <View style={{ width: `${Math.min(100, c.occupancy_pct.value)}%`, height: 10, backgroundColor: color.cedar }} />
              </View>
              <Text variant="caption">{show(c.played_h, String)} h played of {show(c.open_h, String)} h open ({show(c.blocked_h, String)} h closed) · no-shows {show(c.no_show_h, String)} h</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <View style={{ height: 8, width: `${Math.round(((c.revenue_cents.value ?? 0) / maxRev) * 60)}%`, backgroundColor: color.night, borderRadius: radius.pill }} />
                <Text variant="caption">{show(c.revenue_cents, usd)} · {show(c.per_played_hour_cents, usd)}/h</Text>
              </View>
            </>}
          </View>
        ))}
      </Card>

      {r.by_sport.length ? <><SectionTitle>By sport</SectionTitle>
        <Card>{r.by_sport.map((s) => <Text key={s.sport} variant="body">{s.sport}: {s.played_h} h played · {usd(s.revenue_cents)}</Text>)}</Card></> : null}

      {r.by_hour.length ? <><SectionTitle>Busiest hours (played occupancy)</SectionTitle>
        <Card>
          {r.by_hour.map((h) => (
            <View key={h.hour} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }} accessible accessibilityLabel={`${h.hour}:00, ${h.occupancy_pct}%`}>
              <Text variant="caption" style={{ width: 44 }}>{String(h.hour).padStart(2, "0")}:00</Text>
              <View style={{ flex: 1, height: 12, backgroundColor: color.ground, borderRadius: radius.pill, overflow: "hidden" }}>
                <View style={{ width: `${h.occupancy_pct}%`, height: 12, backgroundColor: h.occupancy_pct >= 80 ? color.night : color.cedar }} />
              </View>
              <Text variant="caption" style={{ width: 40, textAlign: "right" }}>{h.occupancy_pct}%</Text>
            </View>
          ))}
        </Card></> : null}
    </ScrollView>
  );
}

export default requireClub(Reports);

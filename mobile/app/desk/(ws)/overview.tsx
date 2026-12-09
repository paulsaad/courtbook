import { useCallback, useEffect } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../../../components/Text";
import { Loading } from "../../../components/StateView";
import { Card, NotYet, Row, SampleBanner, SectionTitle, Shortcut, Stat, usd } from "../../../components/desk/ui";
import { deskKey, deskKV, useDesk } from "../../../lib/desk/context";
import { offers, RANK_LABEL } from "../../../lib/desk/access";
import { pendingWalkIns } from "../../../lib/desk/walkIn";
import { usePullRefresh } from "../../../lib/pullRefresh";
import { addDays, dayKey, midnightIn, timeIn } from "../../../lib/desk/format";
import { clockMinutes, hm } from "../../../lib/desk/calendar";
import { color, space } from "../../../lib/theme";

/**
 * Overview: what reception needs at a glance and the shortcuts to act on it. Courts now and today's list come from the
 * server (club_courts_free_now, desk_bookings); money appears only for ranks that may see it, and only as the server's
 * own figures (club_dashboard) — never added up on the phone.
 */
export default function Overview() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = info.data?.kind === "ok" ? info.data.value.club.timezone : "Asia/Beirut";
  const today = dayKey(new Date(), tz);
  const from = midnightIn(today, tz).toISOString(), to = midnightIn(addDays(today, 1), tz).toISOString();
  const now = useQuery({ queryKey: deskKey(d, "free-now"), queryFn: () => d.source.freeNow(club.club_id), refetchInterval: 60_000 });
  const day = useQuery({ queryKey: deskKey(d, "day", today), queryFn: () => d.source.day(club.club_id, from, to), refetchInterval: 60_000 });
  const dash = useQuery({ queryKey: deskKey(d, "dashboard", today), enabled: offers(club.rank, "dashboard"), queryFn: () => d.source.dashboard(club.club_id, addDays(today, -6), today) });
  const pend = useQuery({ queryKey: deskKey(d, "pending"), queryFn: () => pendingWalkIns(deskKV, d.scope ?? "none") });
  const refetchAll = useCallback(() => [now.refetch(), day.refetch(), dash.refetch(), pend.refetch()], [now, day, dash, pend]);
  const pull = usePullRefresh(refetchAll);
  // a refusal ("forbidden", "not_staff") re-reads the memberships; a club the account left closes the workspace
  const refusal = [info.data, now.data, day.data].find((r) => r?.kind === "error") as { message: string } | undefined;
  useEffect(() => { if (refusal) d.onRefusal(refusal.message); }, [refusal?.message]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (info.isLoading) return <Loading label="Opening the club" />;
  const courts = info.data?.kind === "ok" ? info.data.value.courts : [];
  const rows = day.data?.kind === "ok" ? day.data.value.bookings : [];
  const live = rows.filter((b) => b.status !== "cancelled");
  const holds = live.filter((b) => b.status === "pending");
  const closures = day.data?.kind === "ok" ? day.data.value.blocks : [];
  const uncertain = pend.data?.live.length ?? 0;
  // outside opening hours a court is not "free now": the club is closed (club_courts_free_now answers busy=false then)
  const cl = info.data?.kind === "ok" ? info.data.value.club : null;
  const nowMin = Math.round((Date.now() - midnightIn(today, tz).getTime()) / 60_000);
  const closedNow = !!cl && (nowMin < clockMinutes(cl.open_time) || nowMin >= clockMinutes(cl.close_time));
  const opensAt = cl ? hm(clockMinutes(cl.open_time)) : "";

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: space.xxxl }} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID="desk-overview">
      {d.useSample ? <SampleBanner /> : null}
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text variant="secondary">{RANK_LABEL[club.rank]} · today {today.slice(8)}/{today.slice(5, 7)}</Text>
          {(d.memberships?.length ?? 0) > 1 ? <Text variant="label" style={{ color: color.cedarDeep }} onPress={() => { d.selectClub(null); router.replace("/desk"); }} accessibilityRole="button">Switch club</Text> : null}
        </View>

        {courts.length === 0 ? (
          <NotYet title="This club has no courts yet" body="Add courts, opening hours and prices on the website (Club settings). Bookings start once a court is active." />
        ) : (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              <Shortcut icon="plus" label="New booking" onPress={() => router.push("/desk/walk-in")} testID="shortcut-walk-in" />
              <Shortcut icon="calendar" label="Today's calendar" onPress={() => router.push("/desk/calendar")} />
              <Shortcut icon="search" label="Find a booking" onPress={() => router.push("/desk/find")} />
              {offers(club.rank, "close_court") ? <Shortcut icon="alert" label="Close a court" onPress={() => router.push("/desk/close")} /> : null}
            </View>

            {(uncertain > 0 || holds.length > 0 || closures.length > 0 || (dash.data?.kind === "ok" && dash.data.value.attention.length > 0)) ? (
              <>
                <SectionTitle>Needs attention</SectionTitle>
                <Card style={{ padding: 0 }}>
                  {uncertain > 0 ? <Row icon="alert" label={`${uncertain} walk-in${uncertain > 1 ? "s" : ""} not confirmed`} detail="The answer was lost. Check before booking again." onPress={() => router.push("/desk/walk-in")} /> : null}
                  {holds.map((h) => <Row key={h.id} icon="clock" label={`Hold on ${courts.find((c) => c.id === h.court_id)?.name ?? "a court"} at ${timeIn(h.start_at, tz)}`}
                    detail={h.hold_expires_at ? `Expires ${timeIn(h.hold_expires_at, tz)} unless paid` : "Waiting for payment"} onPress={() => router.push(`/desk/booking/${h.id}`)} />)}
                  {closures.map((k) => <Row key={k.id} icon="alert" label={`${courts.find((c) => c.id === k.court_id)?.name ?? "Court"} closed ${timeIn(k.start_at, tz)}–${timeIn(k.end_at, tz)}`} detail={k.reason ?? undefined} />)}
                  {dash.data?.kind === "ok" ? dash.data.value.attention.filter((a) => a.kind === "unpaid_played").map((a) => <Row key={a.kind} icon="info" label={a.text} onPress={() => router.push("/desk/money")} last />) : null}
                </Card>
              </>
            ) : null}

            <SectionTitle action="Calendar" onAction={() => router.push("/desk/calendar")}>Courts now</SectionTitle>
            <Card style={{ padding: 0 }}>
              {now.data?.kind === "ok" ? now.data.value.map((c, i, a) => (
                <View key={c.court_id} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg, minHeight: 52, borderBottomWidth: i < a.length - 1 ? 1 : 0, borderBottomColor: color.line }}
                  accessible accessibilityLabel={`${c.court_name}: ${closedNow ? `club closed, opens ${opensAt}` : c.busy ? `in use${c.free_at ? ` until ${timeIn(c.free_at, tz)}` : ""}` : "free now"}`}>
                  <Text variant="strong" numberOfLines={1} style={{ flex: 1 }}>{c.court_name}</Text>
                  <Text variant="label" style={{ color: closedNow ? color.muted : c.busy ? color.warnInk : color.cedarDeep }}>{closedNow ? `Closed · opens ${opensAt}` : c.busy ? `▮ In use${c.free_at ? ` until ${timeIn(c.free_at, tz)}` : ""}` : "○ Free now"}</Text>
                </View>
              )) : now.isLoading ? <Loading /> : <View style={{ padding: space.lg }}><Text variant="secondary">Couldn't read the courts. Pull to refresh.</Text></View>}
            </Card>

            <SectionTitle>Today</SectionTitle>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              <Stat label="Bookings today" figure={day.data?.kind === "ok" ? { value: live.length } : { value: null, reason: "couldn't read today" }} note={`${rows.length - live.length} cancelled`} />
              <Stat label="Walk-ins today" figure={day.data?.kind === "ok" ? { value: live.filter((b) => b.source === "desk").length } : { value: null, reason: "couldn't read today" }} />
            </View>

            {offers(club.rank, "dashboard") ? (
              <>
                <SectionTitle action="Reports" onAction={() => router.push("/desk/reports")}>Last 7 days</SectionTitle>
                {dash.data?.kind === "ok" ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                    <Stat label="Court revenue (played)" figure={dash.data.value.revenue_cents} format={usd} />
                    <Stat label="Money received" figure={dash.data.value.received_cents} format={usd} />
                    <Stat label="Not yet received" figure={dash.data.value.outstanding_cents} format={usd} />
                    <Stat label="Occupancy" figure={dash.data.value.occupancy_pct} format={(n) => `${n.toFixed(1)}%`} note="played ÷ open court-hours" />
                  </View>
                ) : dash.data?.kind === "unavailable" ? (
                  <NotYet title="Revenue and occupancy not available yet" body="These figures come from the server's club report (Main, club_dashboard), which is not deployed. Nothing is estimated on the phone." />
                ) : <Loading />}
              </>
            ) : null}

            <SectionTitle>Next up</SectionTitle>
            <Card style={{ padding: 0 }}>
              {live.filter((b) => Date.parse(b.end_at) > Date.now()).sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 5).map((b, i, a) => (
                <Row key={b.id} label={`${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)} · ${courts.find((c) => c.id === b.court_id)?.name ?? ""}`}
                  detail={b.guest_name ?? (b.player_id ? "App player" : "Booking")} onPress={() => router.push(`/desk/booking/${b.id}`)} last={i === a.length - 1} />
              ))}
              {live.length === 0 && day.data?.kind === "ok" ? <View style={{ padding: space.lg }}><Text variant="secondary">No bookings today yet.</Text></View> : null}
            </Card>
          </>
        )}
      </View>
    </ScrollView>
  );
}

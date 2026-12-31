import { tr } from "../../../lib/i18n";
import { ERRORS } from "@shared/types";
import { ClubReadFailed } from "../../../components/desk/ClubReadFailed";
import { ClubLogo } from "../../../components/ClubLogo";
import { useClubLogos } from "../../../lib/clubInfo";
import { useMinuteTick, useToday } from "../../../lib/days";
import { useCallback, useEffect } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../../../components/Text";
import { Loading } from "../../../components/StateView";
import { Card, NotYet, Row, SampleBanner, SectionTitle, Shortcut, Stat, usd } from "../../../components/desk/ui";
import { DayStatus } from "../../../components/desk/DayStatus";
import { SetupCard } from "../../../components/desk/SetupCard";
import { deskKey, deskKV, paymentKV, useDesk } from "../../../lib/desk/context";
import { offers, RANK_LABEL } from "../../../lib/desk/access";
import { pendingWalkIns } from "../../../lib/desk/walkIn";
import { pendingPayments } from "../../../lib/desk/payments";
import { usePullRefresh } from "../../../lib/pullRefresh";
import { addDays, dayKey, midnightIn, timeIn } from "../../../lib/desk/format";
import { color, space } from "../../../lib/theme";

/**
 * Overview: what reception needs at a glance and the shortcuts to act on it — the website's overview (Main's
 * club_overview, draft 0142): today's counts, courts free/in use/closed, occupancy and money are the server's figures,
 * never added up on the phone. Money is shown only when the server sends it (manager and up; "not_permitted" for
 * reception). Courts now and the next bookings come from the 0.8.0 desk functions (club_courts_free_now,
 * desk_bookings), as on the website's calendar.
 */
export default function Overview() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const logos = useClubLogos([club.club_id]);
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = club.timezone;
  const today = useToday(tz);   // date rollover: midnight and the return to the foreground (12 Dec)
  useMinuteTick();   // WS6: the day's status lines (in progress, next, late) follow the clock while open
  const from = midnightIn(today, tz).toISOString(), to = midnightIn(addDays(today, 1), tz).toISOString();
  const now = useQuery({ queryKey: deskKey(d, "free-now"), queryFn: () => d.source.freeNow(club.club_id), refetchInterval: 60_000 });
  const day = useQuery({ queryKey: deskKey(d, "day", today), queryFn: () => d.source.day(club.club_id, from, to), refetchInterval: 60_000 });
  const ov = useQuery({ queryKey: deskKey(d, "overview", today), queryFn: () => d.source.overview(club.club_id, today), refetchInterval: 60_000 });
  const pend = useQuery({ queryKey: deskKey(d, "pending"), queryFn: () => pendingWalkIns(deskKV, d.scope ?? "none") });
  const pays = useQuery({ queryKey: deskKey(d, "payments-pending"), queryFn: () => pendingPayments(paymentKV, d.scope ?? "none"), gcTime: 0 });
  const qc = useQueryClient();
  // the dashboard's own lines (DayStatus) refresh with the rest
  const refetchAll = useCallback(() => [now.refetch(), day.refetch(), ov.refetch(), pend.refetch(), pays.refetch(),
    ...["marks", "outside-hours", "staff-close", "staff-close-check"].map((k) => qc.invalidateQueries({ queryKey: deskKey(d, k) }))], [now, day, ov, pend, pays, qc, d]);
  const pull = usePullRefresh(refetchAll);
  // a refusal ("forbidden", "not_staff") re-reads the memberships; a club the account left closes the workspace
  const refusal = [info.data, now.data, day.data, ov.data].find((r) => r?.kind === "error") as { message: string } | undefined;
  useEffect(() => { if (refusal) d.onRefusal(refusal.message); }, [refusal?.message]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (info.isLoading) return <Loading label="Opening the club" />;
  const courts = info.data?.kind === "ok" ? info.data.value.courts : [];
  const rows = day.data?.kind === "ok" ? day.data.value.bookings : [];
  const live = rows.filter((b) => b.status !== "cancelled");
  const holds = live.filter((b) => b.status === "pending");
  const closures = day.data?.kind === "ok" ? day.data.value.blocks : [];
  const uncertain = pend.data?.live.length ?? 0;
  const unpaid = pays.data?.kind === "ok" ? pays.data.list.length : 0;
  const paysDamaged = pays.data?.kind === "unreadable";
  const o = ov.data?.kind === "ok" ? ov.data.value : null;
  // outside opening hours a court is not "free now": the club is closed. Whether it is open now is the server's answer
  // (club_overview.is_open_now, in the club's time zone); without it, nothing is claimed either way.
  const closedNow = o ? !o.is_open_now : false;
  const opensAt = o?.open_time ?? "";

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: space.xxxl }} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />} testID="desk-overview">
      {d.useSample ? <SampleBanner /> : null}
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.md, gap: space.sm }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          {/* 14 Dec (WS6): the club's logo beside the role, so the club being run is recognisable at a glance (the name is in the header) */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexShrink: 1 }}>
            <ClubLogo name={club.name} uri={logos.data?.get(club.club_id) ?? null} size={36} testID="desk-club-logo" />
            <Text variant="secondary" style={{ flexShrink: 1 }}>{RANK_LABEL[club.rank]} · today {today.slice(8)}/{today.slice(5, 7)}</Text>
          </View>
          {(d.memberships?.length ?? 0) > 1 ? <Text variant="label" style={{ color: color.cedarDeep }} onPress={() => { d.selectClub(null); router.replace("/desk"); }} accessibilityRole="button">Switch club</Text> : null}
        </View>

        <SetupCard />
        {info.data && info.data.kind !== "ok" ? (
          // C6: a failed read of the club is not "no courts" (the courts are unknown); while it loads, nothing is claimed
          <ClubReadFailed read={info.data} onRetry={() => info.refetch()} />
        ) : !info.data ? null : courts.length === 0 ? (
          <NotYet title="This club has no courts yet" body="Add courts, opening hours and prices on the website (Club settings). Bookings start once a court is active." />
        ) : (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              <Shortcut icon="plus" label="New booking" onPress={() => router.push("/desk/walk-in")} testID="shortcut-walk-in" />
              <Shortcut icon="calendar" label="Today's calendar" onPress={() => router.push("/desk/calendar")} />
              <Shortcut icon="search" label="Find a booking" onPress={() => router.push("/desk/find")} />
              {offers(club.rank, "close_court") ? <Shortcut icon="alert" label="Close a court" onPress={() => router.push("/desk/close")} /> : null}
            </View>

            {(uncertain > 0 || unpaid > 0 || paysDamaged || holds.length > 0 || closures.length > 0) ? (
              <>
                <SectionTitle>Needs attention</SectionTitle>
                <Card style={{ padding: 0 }}>
                  {paysDamaged ? <Row icon="alert" label="Payments are paused on this phone" detail="Its record of unconfirmed payments can't be read" onPress={() => router.push("/desk/money")} /> : null}
                  {unpaid > 0 ? <Row icon="alert" label={`${unpaid} payment${unpaid > 1 ? "s" : ""} not confirmed`} detail="The answer was lost. Check before taking another payment." onPress={() => router.push("/desk/money")} /> : null}
                  {uncertain > 0 ? <Row icon="alert" label={`${uncertain} walk-in${uncertain > 1 ? "s" : ""} not confirmed`} detail="The answer was lost. Check before booking again." onPress={() => router.push("/desk/walk-in")} /> : null}
                  {holds.map((h) => <Row key={h.id} icon="clock" label={`Hold on ${courts.find((c) => c.id === h.court_id)?.name ?? "a court"} at ${timeIn(h.start_at, tz)}`}
                    detail={h.hold_expires_at ? `Expires ${timeIn(h.hold_expires_at, tz)} unless paid` : "Waiting for payment"} onPress={() => router.push(`/desk/booking/${h.id}`)} />)}
                  {closures.map((k) => <Row key={k.id} icon="alert" label={`${courts.find((c) => c.id === k.court_id)?.name ?? "Court"} closed ${timeIn(k.start_at, tz)}–${timeIn(k.end_at, tz)}`} detail={k.reason ?? undefined} />)}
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

            <DayStatus overview={o} bookings={day.data?.kind === "ok" ? day.data.value.bookings : null} courts={courts} from={from} to={to} />

            <SectionTitle>Today</SectionTitle>
            {o ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                <Stat label="Bookings today" figure={{ value: o.today.confirmed }} note={`${o.today.still_to_come} still to come · ${o.today.cancelled} cancelled`} />
                <Stat label="Walk-ins / app" figure={{ value: o.today.walk_ins }} format={(n) => `${n} / ${o.today.app}`} note={o.today.no_shows ? tr(`${o.today.no_shows} no-show${o.today.no_shows > 1 ? "s" : ""}`) : undefined} />
                <Stat label="Court time booked" figure={o.occupancy_today.ratio === null ? { value: null, reason: "no court open today" } : { value: o.occupancy_today.ratio }} format={(r) => `${Math.round(r * 100)}%`}
                  note={`${Math.round(o.occupancy_today.booked_min / 60)} h of ${Math.round(o.occupancy_today.available_min / 60)} h open`} />
                <Stat label="Next 7 days" figure={{ value: o.upcoming_7d }} note="bookings ahead" />
              </View>
            ) : ov.isLoading ? <Loading /> : ov.data?.kind === "unavailable" ? (
              <NotYet title="Today's figures not available on this server" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." />
            ) : <Text variant="secondary">Couldn't read today's figures. Pull to refresh.</Text>}

            {o && o.money.state !== "not_permitted" ? (
              <>
                <SectionTitle action={offers(club.rank, "reports") ? "Reports" : undefined} onAction={() => router.push("/desk/reports")}>Money today</SectionTitle>
                {o.money.state === "recorded" ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                    <Stat label="Cash received" figure={{ value: o.money.cash_cents }} format={usd} />
                    <Stat label="Card received" figure={{ value: o.money.card_cents }} format={usd} />
                    <Stat label="Still owed today" figure={{ value: o.money.outstanding_today_cents }} format={usd} />
                    {o.money.refunded_cents ? <Stat label="Refunded" figure={{ value: o.money.refunded_cents }} format={usd} /> : null}
                  </View>
                ) : o.money.state === "not_recorded" ? <Card><Text variant="secondary">This club has not recorded any payment in MatchSlot yet. Money appears here once the desk records one.</Text></Card>
                : o.money.state === "outside_money_window" ? <Card><Text variant="secondary" testID="overview-money-window">{ERRORS.outside_money_window}</Text></Card>
                : <Card><Text variant="secondary">Money for this day isn't shown here.</Text></Card>}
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

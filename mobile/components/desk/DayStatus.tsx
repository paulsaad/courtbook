import { View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../Text";
import { Card, Row, SectionTitle, usd } from "./ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { arrivals, drawerLines, outsideAhead } from "../../lib/desk/dayStatus";
import { timeIn } from "../../lib/desk/format";
import type { DeskBooking, DeskCourt, Overview } from "../../lib/desk/types";
import { color, space } from "../../lib/theme";

const STATE_WORD = { arrived: "✓ arrived", no_show: "✕ no-show", waiting: "… not arrived yet", unknown: "arrival not read" } as const;

/**
 * WS3 (pilot campaign): the dashboard's operational lines — courts now (server counts), arrivals in the next hour,
 * bookings kept outside changed hours, and drawers/closing (club_staff_close: own row for a receptionist, everyone for
 * a manager or owner; the server decides). Every figure is the server's; anything not read says so.
 */
export function DayStatus({ overview, bookings, courts, from, to }: { overview: Overview | null; bookings: DeskBooking[] | null; courts: DeskCourt[]; from: string; to: string }) {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const tz = club.timezone;
  const today = overview?.day ?? null;
  const marks = useQuery({ queryKey: deskKey(d, "marks", from), queryFn: () => d.source.marks(club.club_id, from, to), refetchInterval: 60_000 });
  const outside = useQuery({ queryKey: deskKey(d, "outside-hours"), queryFn: () => d.source.outsideHours(club.club_id), staleTime: 5 * 60_000 });
  const close = useQuery({ queryKey: deskKey(d, "staff-close", today), enabled: !!today, queryFn: () => d.source.staffClose(club.club_id, today!), refetchInterval: 60_000 });
  const check = useQuery({ queryKey: deskKey(d, "staff-close-check", today), enabled: !!today && offers(club.rank, "money_totals"), queryFn: () => d.source.staffCloseCheck(club.club_id, today!), refetchInterval: 120_000 });

  // names as the server gives them to staff (club_money_day: the player's or guest's name), so "App player" is a last resort
  const moneyQ = useQuery({ queryKey: deskKey(d, "money", today), enabled: !!today && offers(club.rank, "money_record"), queryFn: () => d.source.moneyDay(club.club_id, today!), refetchInterval: 60_000 });
  const nameOf = (b: DeskBooking) => (moneyQ.data?.kind === "ok" ? moneyQ.data.value.find((r) => r.booking_id === b.id)?.customer : null) ?? b.guest_name ?? (b.player_id ? "App player" : "Booking");
  const now = Date.now();
  const soon = bookings ? arrivals(bookings, marks.data?.kind === "ok" ? marks.data.value : null, now) : null;
  const kept = outside.data?.kind === "ok" ? outsideAhead(outside.data.value, now) : null;
  const drawers = close.data?.kind === "ok" ? drawerLines(close.data.value) : null;
  const courtName = (id: string | null) => courts.find((c) => c.id === id)?.name ?? "Court";

  return (
    <View style={{ gap: space.sm }} testID="day-status">
      {overview ? (
        <Text variant="secondary" accessibilityLabel={`Courts now: ${overview.free_now} free, ${overview.occupied_now} in use, ${overview.closed_now} closed, of ${overview.courts_active}`}>
          {overview.is_open_now ? `Now: ${overview.free_now} free · ${overview.occupied_now} in use · ${overview.closed_now} closed (of ${overview.courts_active})` : `The club is closed now${overview.closed_now ? ` · ${overview.closed_now} court closure${overview.closed_now > 1 ? "s" : ""} in force` : ""}`}
        </Text>
      ) : null}

      <SectionTitle>Arriving in the next hour</SectionTitle>
      <Card style={{ padding: 0 }}>
        {soon === null ? <View style={{ padding: space.lg }}><Text variant="secondary">Today's bookings couldn't be read. Pull to refresh.</Text></View>
          : soon.length === 0 ? <View style={{ padding: space.lg }}><Text variant="secondary">No booking starts in the next hour.</Text></View>
          : soon.map((a, i, all) => (
            <Row key={a.booking.id} last={i === all.length - 1} testID={`arrival-${i}`}
              label={`${timeIn(a.booking.start_at, tz)} · ${courtName(a.booking.court_id)} · ${nameOf(a.booking)}${a.booking.player_id ? " · app" : ""}`}
              detail={`${STATE_WORD[a.state]}${a.startsInMin > 0 ? ` · starts in ${a.startsInMin} min` : " · started"}`}
              onPress={() => router.push({ pathname: "/desk/booking/[id]", params: { id: a.booking.id, start: a.booking.start_at } })} />
          ))}
      </Card>

      {kept && kept.length > 0 ? (
        <Card style={{ padding: 0 }}>
          <Row icon="alert" label={`${kept.length} booking${kept.length > 1 ? "s" : ""} outside the current opening hours`}
            detail="Kept when the hours changed. Check them with the players." onPress={() => router.push("/desk/hours")} testID="outside-hours" />
        </Card>
      ) : null}

      <SectionTitle action={offers(club.rank, "money_totals") ? "Staff closing" : undefined} onAction={() => router.push("/desk/staff-close")}>Drawers today</SectionTitle>
      <Card>
        {close.isLoading ? <Text variant="secondary">Reading drawers…</Text>
          : close.data?.kind === "unavailable" ? <Text variant="secondary">Drawer status isn't available on this server yet.</Text>
          : drawers === null ? <Text variant="secondary">Drawers couldn't be read. Pull to refresh.</Text>
          : drawers.length === 0 ? <Text variant="secondary">{offers(club.rank, "money_totals") ? "No drawer open and no counted difference today." : "Your drawer isn't open and nothing is waiting to be counted."}</Text>
          : drawers.map((x) => (
            <Text key={x.id} variant="body" accessibilityLabel={`${x.name}: ${x.open ? `${x.open} drawer open` : "drawer closed"}${x.difference !== null && x.difference !== 0 ? `, counted ${x.difference > 0 ? "over" : "short"} by ${usd(Math.abs(x.difference))}` : ""}`}>
              {`${x.name}${x.current ? "" : " (left the club)"}: ${x.open ? `${x.open} drawer open` : "closed"}${x.difference !== null && x.difference !== 0 ? ` · counted ${x.difference > 0 ? "over" : "short"} ${usd(Math.abs(x.difference))}` : ""}`}
            </Text>
          ))}
        {check.data?.kind === "ok" && !check.data.value.reconciled ? (
          <Text variant="strong" style={{ color: color.warnInk, marginTop: space.sm }} accessibilityRole="alert">
            The staff rows don't add up to the club's figures for today. Open Staff closing before closing the day.
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

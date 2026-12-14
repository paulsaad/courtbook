import { View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../Text";
import { Button } from "../Button";
import { Card, SectionTitle, usd } from "./ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { offers } from "../../lib/desk/access";
import { timeIn } from "../../lib/desk/format";
import { color, space } from "../../lib/theme";

/**
 * The booking's money on its own screen (WS13): the server's figures for this booking (club_money_day of its club
 * day): price, what is due, what was collected, refunded, still owed, refund due, online. Never computed here. If the
 * server's row is missing or unreadable, it says so rather than showing zero. Collecting goes through the Money screen,
 * which carries the seen amount and ledger revision (never a payment from this screen).
 */
export function BookingMoney({ bookingId, day, tz }: { bookingId: string; day: string; tz: string }) {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const q = useQuery({ queryKey: deskKey(d, "money", day), queryFn: () => d.source.moneyDay(club.club_id, day), refetchInterval: 30_000 });
  if (!offers(club.rank, "money_record")) return null;
  const row = q.data?.kind === "ok" ? q.data.value.find((r) => r.booking_id === bookingId) ?? null : null;
  const unavailable = q.data?.kind === "unavailable" || q.data?.kind === "error" || (q.data?.kind === "ok" && !row);
  const L = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, flexWrap: "wrap" }} accessible accessibilityLabel={`${k}: ${v}`}>
      <Text variant="body" style={{ flexShrink: 1 }}>{k}</Text><Text variant={strong ? "strong" : "body"}>{v}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.xs }} testID="desk-booking-money">
      <SectionTitle>Money for this booking</SectionTitle>
      <Card>
        {q.isLoading ? <Text variant="secondary">Reading the money…</Text>
          : unavailable ? <Text variant="secondary">The money for this booking can't be shown right now (not zero: not read). Open Money or pull down to try again.</Text>
          : row ? (
            <>
              <L k="Price" v={usd(row.price_cents)} />
              {row.due_cents !== row.price_cents ? <L k="Due" v={usd(row.due_cents)} /> : null}
              <L k="Collected" v={usd(row.paid_cents)} />
              {row.refunded_cents ? <L k="Refunded" v={usd(row.refunded_cents)} /> : null}
              <L k="Still owed" v={row.outstanding_cents ? usd(row.outstanding_cents) : "Nothing"} strong />
              {row.refund_due_cents ? <Text variant="strong" style={{ color: color.danger }}>Refund due to the player: {usd(row.refund_due_cents)} (the owner settles it)</Text> : null}
              {row.paid_online ? <Text variant="caption">Part of this was paid online in the app.</Text> : null}
              <Text variant="caption">As of {timeIn(new Date(q.dataUpdatedAt).toISOString(), tz)}, from the club's records.</Text>
            </>
          ) : null}
        {row && row.outstanding_cents > 0 && row.status === "confirmed" ? (
          <Button variant="secondary" label="Collect at the Money screen" onPress={() => router.push({ pathname: "/desk/money", params: { booking: bookingId, day } })} />
        ) : null}
      </Card>
    </View>
  );
}

import { ltr, trParts } from "../../lib/i18n";
import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../Text";
import { Button } from "../Button";
import { Loading } from "../StateView";
import { Card, NotYet, Row, usd } from "./ui";
import { deskErrorText } from "../../lib/desk/checkIn";
import { deskKey, useDesk } from "../../lib/desk/context";
import { dateIn, timeIn } from "../../lib/desk/format";
import { pageLabel } from "../../lib/desk/find";
import type { Customer, CustomerBooking } from "../../lib/desk/types";
import { color, radius, space } from "../../lib/theme";
import { offers } from "../../lib/desk/access";
import { RemoveGuest } from "./RemoveGuest";

/**
 * Customers of this club (draft 0151): the server searches, pages and counts (total = all matches; never counted on
 * the phone). Tapping a customer opens their bookings at this club underneath, also paged by the server. Walk-ins with
 * the same name are separate people unless the server groups them (D-CU1: nothing merged on the phone). Names and
 * phones stay in this screen's memory only; a customer's key never goes into a route, a link or storage.
 */
export function CustomerResults({ term, tz }: { term: string; tz: string }) {
  const d = useDesk();
  const club = d.club!;
  const [pages, setPages] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [lastTerm, setLastTerm] = useState(term);
  if (lastTerm !== term) { setLastTerm(term); setPages(1); setOpen(null); }
  const reads = useQuery({
    queryKey: deskKey(d, "customers", term, pages),
    queryFn: async () => {
      const out: Customer[] = []; let total: number | null = null;
      for (let p = 0; p < pages; p++) {
        const r = await d.source.customers(club.club_id, term, out.length);
        if (r.kind !== "ok") return out.length ? { kind: "ok" as const, rows: out, total: total ?? out.length, partial: deskErrorText(r.kind === "error" ? r.message : undefined) } : r;
        if (p === 0) total = r.value.total;
        out.push(...r.value.rows);
        if (!r.value.rows.length) break;
      }
      return { kind: "ok" as const, rows: out, total: total ?? 0, partial: null as string | null };
    },
  });
  const v = reads.data;
  if (reads.isLoading) return <Loading label="Searching customers" />;
  if (!v) return null;
  if (v.kind === "unavailable") return <NotYet title="Customer search not available on this server" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." />;
  if (v.kind === "error") return <NotYet title="Couldn't search customers" body={deskErrorText(v.message)} />;
  if (!v.rows.length) return <Text variant="secondary">No customer matches “{term}”.</Text>;
  return (
    <View style={{ gap: space.sm }} testID="customer-results">
      <Text variant="caption" accessibilityLiveRegion="polite">{pageLabel(0, v.rows.length, v.total)}</Text>
      <Card style={{ padding: 0 }}>
        {v.rows.map((c, i, a) => (
          <View key={c.customer_key}>
            <Row last={i === a.length - 1 && open !== c.customer_key} testID={`customer-${i}`}
              label={`${c.name ?? "Unnamed"}${c.kind === "player" ? " · app" : ""}`}
              detail={trParts([c.phone ? ltr(c.phone) : null, c.bookings === 1 ? "1 booking" : `${c.bookings} bookings`, c.no_shows ? `${c.no_shows} no-show${c.no_shows > 1 ? "s" : ""}` : null, c.next_visit ? `next ${dateIn(c.next_visit, tz)} ${timeIn(c.next_visit, tz)}` : c.last_visit ? `last ${dateIn(c.last_visit, tz)}` : null])}
              onPress={() => setOpen(open === c.customer_key ? null : c.customer_key)} />
            {open === c.customer_key ? <CustomerHistory customerKey={c.customer_key} name={c.name} tz={tz} /> : null}
          </View>
        ))}
      </Card>
      {v.partial ? <Text variant="secondary" accessibilityRole="alert">{`More customers couldn't load: ${v.partial}`}</Text> : null}
      {v.rows.length < v.total && !v.partial ? <Button variant="secondary" label={`Show more (${v.total - v.rows.length} more)`} onPress={() => setPages(pages + 1)} /> : null}
    </View>
  );
}

// club_customer_bookings attendance: arrived, no_show, not_recorded, cancelled, upcoming (the last two say nothing new)
const ATTEND: Record<string, string> = { arrived: "came", not_recorded: "arrival not recorded" };
const STATUS: Record<string, string> = { confirmed: "", cancelled: "cancelled", no_show: "no-show", pending: "requested" };

// #439 WS14 wording (the website's): hidden cells read "Owner only", never $0.00
export const MONEY_OWNER_ONLY = "paid: Owner only (older than the last 93 club days)";
export function moneyLine(b: CustomerBooking): string {
  // the server's figures as they are; a figure the server did not give is "not read", never $0
  const f = (n: number | null) => (n === null || n === undefined ? "not read" : usd(Number(n)));
  // #435 round 2: money outside the reader's window is the owner's; say so instead of "not read"
  if (b.money_hidden === true) return `price ${f(b.price_cents)} · ${MONEY_OWNER_ONLY}`;
  const parts = [`price ${f(b.price_cents)}`, `paid ${f(b.paid_cents)}`];
  if (b.outstanding_cents !== null && Number(b.outstanding_cents) > 0) parts.push(`owes ${f(b.outstanding_cents)}`);
  if (b.refund_due_cents !== null && Number(b.refund_due_cents) > 0) parts.push(`refund due ${f(b.refund_due_cents)}`);
  return parts.join(" · ");
}

export function CustomerHistory({ customerKey, name, tz }: { customerKey: string; name: string | null; tz: string }) {
  const d = useDesk();
  const club = d.club!;
  const [pages, setPages] = useState(1);
  const q = useQuery({
    queryKey: deskKey(d, "customer-bookings", customerKey, pages),
    queryFn: async () => {
      const out: CustomerBooking[] = []; let total = 0;
      for (let p = 0; p < pages; p++) {
        const r = await d.source.customerBookings(club.club_id, customerKey, out.length);
        if (r.kind !== "ok") return out.length ? { kind: "ok" as const, rows: out, total } : r;
        if (p === 0) total = r.value.total;
        out.push(...r.value.rows);
        if (!r.value.rows.length) break;
      }
      return { kind: "ok" as const, rows: out, total };
    },
  });
  const v = q.data;
  return (
    <View style={{ padding: space.md, gap: space.sm, backgroundColor: color.ground, borderRadius: radius.md }} testID="customer-history"
      accessibilityLabel={`Bookings of ${name ?? "this customer"} at this club`}>
      <Text variant="label">{`Bookings of ${name ?? "this customer"} at this club`}</Text>
      {q.isLoading ? <Loading label="Loading bookings" /> : !v ? null : v.kind === "unavailable" ? <Text variant="secondary">Customer history isn't available on this server yet.</Text>
        : v.kind === "error" ? <Text variant="secondary" accessibilityRole="alert">{deskErrorText(v.message)}</Text>
        : !v.rows.length ? <Text variant="secondary">No bookings at this club.</Text> : (
          <>
            <Text variant="caption">{pageLabel(0, v.rows.length, v.total)}</Text>
            {v.rows.map((b) => (
              <View key={b.booking_id} accessible style={{ gap: 2, paddingVertical: 4 }}>
                <Text variant="body">{`${b.upcoming ? "Upcoming · " : ""}${dateIn(b.start_at, tz)} ${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)} · ${b.court}${STATUS[b.status] ? ` · ${STATUS[b.status]}` : ""}${b.attendance && ATTEND[b.attendance] ? ` · ${ATTEND[b.attendance]}` : ""}`}</Text>
                <Text variant="secondary">{moneyLine(b)}</Text>
              </View>
            ))}
            {v.rows.length < v.total ? <Button variant="secondary" label={`Show more (${v.total - v.rows.length} more)`} onPress={() => setPages(pages + 1)} /> : null}
            {/* a walk-in's privacy request: managers and owners (as on the website); the database decides the rest */}
            {customerKey.startsWith("guest:") && offers(club.rank, "settings_edit") && !d.useSample
              ? <RemoveGuest key={customerKey} club={club.club_id} visits={v.rows} onDone={() => void q.refetch()}
                  label={(b) => `${dateIn(b.start_at, tz)} ${timeIn(b.start_at, tz)} · ${b.court}${b.attendance && ATTEND[b.attendance] ? ` · ${ATTEND[b.attendance]}` : ""}`} /> : null}
          </>
        )}
    </View>
  );
}

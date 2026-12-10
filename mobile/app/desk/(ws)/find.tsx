import { useEffect, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FIND_DEBOUNCE_MS, FIND_PAGE, findSearchable, pageLabel } from "../../../lib/desk/find";
import { Button } from "../../../components/Button";
import { deskErrorText } from "../../../lib/desk/checkIn";
import { Text } from "../../../components/Text";
import { Loading } from "../../../components/StateView";
import { Card, NotYet, Row, SampleBanner, SectionTitle } from "../../../components/desk/ui";
import { deskKey, useDesk } from "../../../lib/desk/context";
import { addDays, dateIn, dayKey, midnightIn, timeIn } from "../../../lib/desk/format";
import { color, font, radius, space, TOUCH } from "../../../lib/theme";
import type { DeskBooking } from "../../../lib/desk/types";

/**
 * Find a booking or a customer by name or phone:
 *  - bookings: the next 7 days of this club's bookings (desk_bookings) with their names and phones
 *    (club_booking_contacts), matched the way the website's calendar search matches (findBooking.ts);
 *  - customers: Main's club_customers (draft 0142), searched by the server, only people who booked at this club.
 * Names and phones stay in memory for this session only.
 */
const MIN = findSearchable;
export function matchBooking(b: DeskBooking, who: { name: string | null; phone: string | null } | undefined, term: string): boolean {
  const q = term.trim().toLowerCase(), digits = q.replace(/\D/g, "");
  if (digits.length >= 3 && /^[\d\s+()-]+$/.test(q)) return (who?.phone ?? b.guest_phone ?? "").replace(/\D/g, "").includes(digits);
  if (q.length < 2) return false;
  return [b.guest_name, who?.name].some((n) => (n ?? "").toLowerCase().includes(q));
}

export default function Find() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const [text, setText] = useState("");
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = club.timezone;
  const today = dayKey(new Date(), tz);
  // WS9: ask the server once typing pauses; clearing applies at once
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = text.trim();
    if (t === "") { setTerm(""); return; }
    const h = setTimeout(() => setTerm(t), FIND_DEBOUNCE_MS);
    return () => clearTimeout(h);
  }, [text]);
  const [offset, setOffset] = useState(0);
  const [lastTerm, setLastTerm] = useState(term);
  if (lastTerm !== term) { setLastTerm(term); setOffset(0); }
  // every date (last 93 days and everything ahead), paged by the server (club_find_bookings, 0142/0143)
  const server = useQuery({ queryKey: deskKey(d, "find", term, offset), enabled: MIN(term), queryFn: () => d.source.find(club.club_id, term, offset, FIND_PAGE) });
  const useServer = server.data?.kind === "ok" || (server.data?.kind === "error");
  // fallback while a server has no club_find_bookings: the next 7 days, searched on the phone as before
  const week = useQuery({
    queryKey: deskKey(d, "find-week", today), enabled: MIN(term) && server.data?.kind === "unavailable",
    queryFn: async (): Promise<{ rows: DeskBooking[]; who: Record<string, { name: string | null; phone: string | null }>; error?: undefined } | { error: string; rows?: undefined; who?: undefined }> => {
      const wk = await d.source.day(club.club_id, midnightIn(today, tz).toISOString(), midnightIn(addDays(today, 7), tz).toISOString());
      if (wk.kind !== "ok") return { error: wk.kind === "error" ? wk.message : "unavailable" };
      const ids = wk.value.bookings.map((b) => b.id);
      const c = ids.length ? await d.source.contacts(club.club_id, ids) : { kind: "ok" as const, value: {}, origin: d.source.origin };
      return { rows: wk.value.bookings, who: c.kind === "ok" ? c.value : {} };
    },
  });
  const people = useQuery({ queryKey: deskKey(d, "customers", term), enabled: MIN(term), queryFn: () => d.source.customers(club.club_id, term) });
  const found = week.data?.rows ? week.data : null;
  const hits = found ? found.rows.filter((b) => matchBooking(b, found.who[b.id], term)).sort((a, b) => a.start_at.localeCompare(b.start_at)).slice(0, 20) : [];
  const courts = info.data?.kind === "ok" ? info.data.value.courts : [];
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxxl }} testID="desk-find">
      {d.useSample ? <SampleBanner /> : null}
      <TextInput value={text} onChangeText={setText} placeholder="Name or phone" accessibilityLabel="Search bookings and customers by name or phone" autoFocus
        style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink }} placeholderTextColor={color.muted} />
      {!MIN(term) ? <Text variant="secondary">Type at least two letters or three digits.</Text> : (
        <>
          {useServer || server.isLoading ? (
            <>
              <SectionTitle>Bookings, every date</SectionTitle>
              {server.isLoading ? <Loading label="Searching" /> : server.data?.kind !== "ok" ? <NotYet title="Couldn't search the bookings" body={server.data?.kind === "error" ? deskErrorText(server.data.message) : "Check the connection and try again."} /> : (() => {
                const rows = server.data.value, total = rows[0]?.total_matches ?? (offset === 0 ? 0 : offset);
                return (
                  <>
                    <Text variant="caption" accessibilityLiveRegion="polite">{rows.length === 0 && offset === 0 ? `No booking matches “${term}”.` : pageLabel(offset, rows.length, total)}</Text>
                    {rows.length ? (
                      <Card style={{ padding: 0 }}>
                        {rows.map((r, i, a) => (
                          <Row key={r.booking_id} last={i === a.length - 1} label={`${r.name ?? "Booking"}${r.status === "cancelled" ? " · cancelled" : r.status === "no_show" ? " · no-show" : ""}${r.upcoming ? "" : " · past"}`}
                            detail={`${dateIn(r.start_at, tz)} · ${timeIn(r.start_at, tz)}–${timeIn(r.end_at, tz)} · ${r.court_name}`}
                            onPress={() => router.push({ pathname: "/desk/booking/[id]", params: { id: r.booking_id, start: r.start_at } })} />
                        ))}
                      </Card>
                    ) : null}
                    {total > FIND_PAGE ? (
                      <View style={{ flexDirection: "row", gap: space.sm }}>
                        <Button variant="secondary" label="Previous" disabled={offset === 0} onPress={() => setOffset(Math.max(0, offset - FIND_PAGE))} />
                        <Button variant="secondary" label="Next" disabled={offset + rows.length >= total} onPress={() => setOffset(offset + FIND_PAGE)} />
                      </View>
                    ) : null}
                  </>
                );
              })()}
            </>
          ) : (<>
          <SectionTitle>Bookings, next 7 days</SectionTitle>
          {week.isLoading ? <Loading label="Searching" /> : week.data?.error ? <NotYet title="Couldn't search the bookings" body="Check the connection and try again." /> :
            hits.length === 0 ? <Text variant="secondary">No booking in the next 7 days matches “{term}”.</Text> : (
              <Card style={{ padding: 0 }}>
                {hits.map((b, i, a) => {
                  const who = found?.who[b.id];
                  return <Row key={b.id} last={i === a.length - 1} label={`${who?.name ?? b.guest_name ?? (b.player_id ? "App player" : "Booking")}${b.status === "cancelled" ? " · cancelled" : ""}`}
                    detail={`${dateIn(b.start_at, tz)} · ${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)} · ${courts.find((k) => k.id === b.court_id)?.name ?? ""}`}
                    onPress={() => router.push({ pathname: "/desk/booking/[id]", params: { id: b.id, start: b.start_at } })} />;
                })}
              </Card>
            )}
          </>)}
          <SectionTitle>Customers of this club</SectionTitle>
          {people.isLoading ? <Loading /> : people.data?.kind === "unavailable" ? <NotYet title="Customer search not available on this server" body="It comes from Main's club_customers (draft 0142), not deployed here." /> :
            people.data?.kind !== "ok" ? <NotYet title="Couldn't search customers" body="Check the connection and try again." /> :
            people.data.value.length === 0 ? <Text variant="secondary">No customer matches “{term}”.</Text> : (
              <Card style={{ padding: 0 }}>
                {people.data.value.map((c, i, a) => (
                  <Row key={c.customer_key} last={i === a.length - 1} label={`${c.name ?? "Unnamed"}${c.kind === "player" ? " · app" : ""}`}
                    detail={`${c.bookings} booking${c.bookings === 1 ? "" : "s"}${c.no_shows ? ` · ${c.no_shows} no-show` : ""}${c.next_visit ? ` · next ${dateIn(c.next_visit, tz)} ${timeIn(c.next_visit, tz)}` : c.last_visit ? ` · last ${dateIn(c.last_visit, tz)}` : ""}`} />
                ))}
              </Card>
            )}
        </>
      )}
      <View />
    </ScrollView>
  );
}

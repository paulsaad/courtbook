import { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text } from "../../../components/Text";
import { Loading } from "../../../components/StateView";
import { Card, NotYet, Row, SampleBanner } from "../../../components/desk/ui";
import { deskKey, useDesk } from "../../../lib/desk/context";
import { addDays, dateIn, dayKey, midnightIn, timeIn } from "../../../lib/desk/format";
import { color, font, radius, space, TOUCH } from "../../../lib/theme";
import type { DeskBooking } from "../../../lib/desk/types";

/**
 * Find a booking by guest name or phone, any day (Main's desk_find_bookings, R1; ≤ 20 rows). Until that function is
 * deployed, the search covers the next 7 days read through desk_bookings, and says so.
 */
export default function Find() {
  const d = useDesk();
  const router = useRouter();
  const club = d.club!;
  const [text, setText] = useState("");
  const info = useQuery({ queryKey: deskKey(d, "info"), queryFn: () => d.source.club(club.club_id) });
  const tz = info.data?.kind === "ok" ? info.data.value.club.timezone : "Asia/Beirut";
  const today = dayKey(new Date(), tz);
  const term = text.trim();
  const q = useQuery({
    queryKey: deskKey(d, "find", term), enabled: term.length >= 2,
    queryFn: async (): Promise<{ rows: DeskBooking[]; scope: "server" | "week" } | { error: string }> => {
      const r = await d.source.find(club.club_id, term, midnightIn(addDays(today, -7), tz).toISOString(), midnightIn(addDays(today, 60), tz).toISOString());
      if (r.kind === "ok") return { rows: r.value, scope: "server" };
      if (r.kind === "error") return { error: r.message };
      // interim: the next 7 days through desk_bookings, filtered here by name or phone only
      const wk = await d.source.day(club.club_id, midnightIn(today, tz).toISOString(), midnightIn(addDays(today, 7), tz).toISOString());
      if (wk.kind !== "ok") return { error: wk.kind === "error" ? wk.message : "unavailable" };
      const n = term.toLowerCase(), digits = term.replace(/\D/g, "");
      return { rows: wk.value.bookings.filter((b) => (b.guest_name ?? "").toLowerCase().includes(n) || (digits.length >= 3 && (b.guest_phone ?? "").replace(/\D/g, "").includes(digits))).slice(0, 20), scope: "week" };
    },
  });
  const courts = info.data?.kind === "ok" ? info.data.value.courts : [];
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxxl }} testID="desk-find">
      {d.useSample ? <SampleBanner /> : null}
      <TextInput value={text} onChangeText={setText} placeholder="Guest name or phone" accessibilityLabel="Search bookings by guest name or phone" autoFocus
        style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink }} placeholderTextColor={color.muted} />
      {term.length < 2 ? <Text variant="secondary">Type at least two letters or three digits.</Text> : q.isLoading ? <Loading label="Searching" /> : q.data && "error" in q.data ? (
        <NotYet title="Couldn't search" body="Check the connection and try again." />
      ) : q.data ? (
        <>
          {q.data.scope === "week" ? <Text variant="caption">Searching the next 7 days. Searching every day needs the server's booking search (Main, R1), not deployed yet.</Text> : null}
          {q.data.rows.length === 0 ? <Text variant="secondary">No booking matches “{term}”.</Text> : (
            <Card style={{ padding: 0 }}>
              {q.data.rows.map((b, i, a) => (
                <Row key={b.id} last={i === a.length - 1} label={`${b.guest_name ?? (b.player_id ? "App player" : "Booking")}${b.status === "cancelled" ? " · cancelled" : ""}`}
                  detail={`${dateIn(b.start_at, tz)} · ${timeIn(b.start_at, tz)}–${timeIn(b.end_at, tz)} · ${courts.find((k) => k.id === b.court_id)?.name ?? ""}`}
                  onPress={() => router.push({ pathname: "/desk/booking/[id]", params: { id: b.id, start: b.start_at } })} />
              ))}
            </Card>
          )}
        </>
      ) : null}
      <View />
    </ScrollView>
  );
}

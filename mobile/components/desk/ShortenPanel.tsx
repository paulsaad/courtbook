import { tr } from "../../lib/i18n";
import { useRef, useState } from "react";
import { View } from "react-native";
import * as Crypto from "expo-crypto";
import { Text } from "../Text";
import { Button } from "../Button";
import { Chip } from "../Chip";
import { Card, usd } from "./ui";
import { useDesk } from "../../lib/desk/context";
import { timeIn } from "../../lib/desk/format";
import { shortenChoices, shortenErrorText } from "../../lib/desk/shorten";
import type { DeskBooking } from "../../lib/desk/types";
import { space } from "../../lib/theme";

/**
 * Shorten a booking yet. Two separate things are shown separately: the court time released (time only) and
 * the price of the new length as the SERVER quotes it. What is still owed is the server's (new price − collected); if
 * more was collected than the new price, the server refuses and nothing changes (no automatic refund).
 */
export function ShortenPanel({ b, grid, minMinutes, tz, onDone }: { b: DeskBooking; grid: number; minMinutes: number; tz: string; onDone: (msg: string) => void }) {
  const d = useDesk();
  const choices = shortenChoices(b, grid, minMinutes, Date.now());
  const [pick, setPick] = useState<number | null>(null);
  const [quote, setQuote] = useState<{ current: number; next: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const req = useRef(Crypto.randomUUID());   // one id for this shortening: a retry after a lost answer replays it
  if (!choices.length) return <Card><Text variant="secondary">This booking can't be made shorter (already the minimum length, or ending).</Text></Card>;
  const c = pick === null ? null : choices[pick];
  const check = async (i: number) => {
    setPick(i); setQuote(null); setMsg(null); setBusy(true);
    const ch = choices[i];
    const q = await d.source.quoteMove(b.id, b.court_id, ch.start, ch.end);
    setBusy(false);
    if (q.kind === "ok") setQuote(q.value); else setMsg(shortenErrorText(q.kind === "error" ? q.message : undefined));
  };
  const send = async () => {
    if (!c || !quote) return;
    setBusy(true);
    const r = await d.source.shorten(b.id, c.start, c.end, quote.next, { start: b.start_at, end: b.end_at }, req.current);
    setBusy(false);
    if (r.kind === "ok") { req.current = Crypto.randomUUID(); onDone(`Shortened to ${timeIn(r.value.start_at, tz)}–${timeIn(r.value.end_at, tz)}. The released time is bookable again.`); }
    else { setMsg(shortenErrorText(r.kind === "error" ? r.message : undefined)); d.onRefusal(r.kind === "error" ? r.message : undefined); }
  };
  return (
    <Card>
      <Text variant="strong">New time (inside the booking)</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {choices.map((ch, i) => <Chip key={`${ch.start}-${ch.end}`} label={`${timeIn(ch.start, tz)}–${timeIn(ch.end, tz)}`} selected={pick === i} onPress={() => void check(i)} role="radio" />)}
      </View>
      {c ? (
        <View style={{ gap: space.xs }} accessible accessibilityLabel={tr("What changes")}>
          <Text variant="body">Court time released: {[c.releasedBefore, c.releasedAfter].filter(Boolean).map((r) => `${timeIn(r![0], tz)}–${timeIn(r![1], tz)}`).join(" and ")}</Text>
          {quote ? <Text variant="body">Price (from the club's prices): {quote.next === quote.current ? `stays ${usd(Math.round(quote.current * 100))}` : `${usd(Math.round(quote.current * 100))} → ${usd(Math.round(quote.next * 100))}`}</Text>
            : busy ? <Text variant="secondary">Asking the server for the price…</Text> : null}
          <Text variant="caption">Money already collected is never refunded automatically. If more was collected than the new price, the change is refused.</Text>
        </View>
      ) : null}
      {msg ? <Text variant="strong" accessibilityRole="alert">{msg}</Text> : null}
      <Button label="Shorten the booking" disabled={!c || !quote} busy={busy} onPress={() => void send()} />
    </Card>
  );
}

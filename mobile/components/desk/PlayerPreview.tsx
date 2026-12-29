import { View } from "react-native";
import { AlertText, Text } from "../Text";
import { Loading } from "../StateView";
import { Card } from "./ui";
import { dayLabel, timeIn } from "../../lib/desk/format";
import { ltr, tr, trParts } from "../../lib/i18n";
import { previewSummary } from "../../lib/desk/setup";
import type { Read } from "../../lib/desk/source";
import type { PreviewRow } from "../../lib/desk/types";

/** WS11: "What players will be offered" (as the website's setup step): the server's reading of the next 3 days. */
export function PlayerPreview({ read, loading, tz }: { read: Read<PreviewRow[]> | undefined; loading: boolean; tz: string }) {
  if (loading) return <Loading label="Checking what players will see" />;
  if (!read || read.kind !== "ok") {
    return <View testID="setup-preview"><Card><Text variant="strong">What players will be offered</Text><Text variant="secondary" testID="setup-preview-unread">{read?.kind === "unavailable" ? "This check isn't available on this server yet." : "Couldn't check this just now. Pull down to try again."}</Text></Card></View>;
  }
  const p = previewSummary(read.value);
  return (
    <View testID="setup-preview"><Card>
      <Text variant="strong">What players will be offered</Text>
      {p.kind === "problem" ? <AlertText testID="setup-preview-problem">{p.text}</AlertText>
        : p.kind === "none" ? <Text variant="secondary" testID="setup-preview-none">No free start times with a price in the next 3 days.</Text>
        : (
          <>
            <Text variant="secondary" testID="setup-preview-total">{`${p.total} free start times in the next 3 days`}</Text>
            {p.rows.map((r, i) => (
              <Text key={i} variant="caption" testID="setup-preview-row">{trParts([tr(dayLabel(r.day)), ltr(r.court), `${r.free} free`, r.first ? `first ${timeIn(r.first, tz)}` : null, r.price != null ? ltr(`$${r.price}`) : null])}</Text>
            ))}
          </>
        )}
      <Text variant="caption">Only you and the club's managers see this. Players see the club once MatchSlot has approved it and it is published.</Text>
    </Card></View>
  );
}

/** Main M7: the "price changed" question as the app asks it (a system dialog, Alert.alert in app/club/[id].tsx), drawn here
 *  as a plain card because jsdom has no system dialogs. The words are exactly priceChangeText's, translated as the app does. */
import { View } from "react-native";
import { Text } from "../../../components/Text";
import { priceChangeText, type Quote } from "../../../lib/quote";
import { tr } from "../../../lib/i18n";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
it("pricechange", async () => {
  const now: Quote = { v: 1, court_id: "k1", start_at: "2026-12-26T16:00:00Z", end_at: "2026-12-26T17:30:00Z", payment_mode: "at_desk", currency: "USD",
    court_price: 40, platform_fee: 0, online_amount: 0, at_club_amount: 40, total: 40 };
  const t = priceChangeText({ court_price: 30, platform_fee: 0, payment_mode: "at_desk" }, now, 90);
  await snapshot(`pricechange-${tag}-${lang}`, (
    <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 28 }}>
      <View style={{ backgroundColor: "#fff", borderRadius: 18, padding: 20, gap: 10 }}>
        <Text variant="strong">{tr(t.title)}</Text>
        {t.message.split("\n").map((l, i) => (l ? <Text key={i} variant="secondary">{tr(l)}</Text> : <View key={i} style={{ height: 4 }} />))}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 22, marginTop: 8 }}>
          <Text variant="strong" style={{ color: "#0B6B4F" }}>{tr("Not now")}</Text>
          <Text variant="strong" style={{ color: "#0B6B4F" }}>{tr(t.accept)}</Text>
        </View>
      </View>
      <Text variant="caption" style={{ color: "#fff", marginTop: 10, textAlign: "center" }}>Preview of the system dialog (drawn by the phone on device)</Text>
    </View>
  ));
});

/** A12: the 12 activities' icons + the generic fallback, at chip (20), card (28) and large (48) sizes. */
import { View } from "react-native";
import { Text } from "../../../components/Text";
import { SportMark } from "../../../components/SportMark";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
const ALL = ["padel", "tennis", "football", "basketball", "volleyball", "squash", "badminton", "table_tennis", "personal_training", "skiing", "swimming", "yoga", "archery_new"];
it("sportsicons", async () => {
  await snapshot(`sportsicons-${tag}-${lang}`, (
    <View style={{ flex: 1, backgroundColor: "#fff", padding: 16, gap: 10 }}>
      {ALL.map((s) => (
        <View key={s} style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <SportMark sport={s} size={20} /><SportMark sport={s} size={28} /><SportMark sport={s} size={48} />
          <Text variant="secondary" noTranslate>{s === "archery_new" ? "unknown code → generic" : s}</Text>
        </View>
      ))}
    </View>
  ));
});

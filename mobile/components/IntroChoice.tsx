import { tr } from "../lib/i18n";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Text } from "./Text";
import { Button } from "./Button";
import { Emblem } from "./Brand";
import { useSession } from "../lib/session";
import { useIntroSeen, type IntroChoice as Choice } from "../lib/intro";
import { useCoverShown } from "../lib/a11yCover";
import { color, font, MAX_FONT_SCALE, space } from "../lib/theme";

/**
 * First launch only (lib/intro): MatchSlot, FIND · BOOK · PLAY, then Player (primary), Coach and Club Owner (18 Dec: three
 * roles, one account; equally visible),
 * and a quiet sign-in for people who already have an account. The choice opens a journey; it never grants access.
 */
export function IntroChoice() {
  const session = useSession();
  const signedIn = session.status === "loading" ? null : session.status === "signed-in";
  const { seen, finish } = useIntroSeen(signedIn);
  if (seen !== false || signedIn !== false) return null;
  const pick = (c: Choice) => {
    void finish();
    if (c === "club_owner") router.push("/register-club");
    else if (c === "coach") router.push("/register-coach");
    else if (c === "sign_in") router.push("/sign-in");
  };
  return (
    <View style={s.cover} accessibilityViewIsModal testID="intro-choice">
      <CoverShown />
      <View style={s.mid}>
        <Emblem width={132} />
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={s.name} accessibilityRole="header">MatchSlot</Text>
        <Text maxFontSizeMultiplier={1.3} style={s.tag} accessibilityLabel={tr("Find, book, play")}>FIND · BOOK · PLAY</Text>
      </View>
      <View style={s.actions}>
        <Button label="Player" onPress={() => pick("player")} testID="intro-player" />
        <Button label="Coach" variant="secondary" onPress={() => pick("coach")} testID="intro-coach" />
        <Button label="Club Owner" variant="secondary" onPress={() => pick("club_owner")} testID="intro-club-owner" />
        <Button label="I already have an account · Sign in" variant="quiet" onPress={() => pick("sign_in")} testID="intro-sign-in" />
      </View>
    </View>
  );
}

function CoverShown() { useCoverShown(); return null; }

const s = StyleSheet.create({
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.ground, zIndex: 95,
           paddingHorizontal: space.xl, paddingTop: space.xxxl * 2, paddingBottom: space.xxxl, justifyContent: "space-between" },
  mid: { alignItems: "center", gap: space.md, marginTop: space.xxxl },
  name: { fontFamily: font.semibold, fontSize: 32, lineHeight: 38, color: color.ink, marginTop: space.lg },
  tag: { fontFamily: font.medium, fontSize: 13, letterSpacing: 3, color: color.muted },
  actions: { gap: space.md },
});

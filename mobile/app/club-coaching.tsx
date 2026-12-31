import { ScrollView, StyleSheet, View } from "react-native";
import { useSession } from "../lib/session";
import { ClubEntry } from "../components/desk/ClubEntry";
import { ClubOwnerEntry } from "../components/ClubOwnerEntry";
import { CoachEntry } from "../components/CoachEntry";
import { SignInPrompt } from "../components/SignInPrompt";
import { color, space } from "../lib/theme";

/**
 * Profile → Club & coaching (UX simplification, Paul 26 Dec). The club and coaching ways in, moved off the main Profile
 * so an ordinary player's profile is not two large application panels. Same components, same rules: the club workspace
 * only for staff the server lists (ClubEntry), register a club / follow applications (ClubOwnerEntry), the coach
 * workspace, application or Become a coach, and My lessons (CoachEntry). Applying never grants anything by itself.
 */
export default function ClubCoaching() {
  const session = useSession();
  return (
    <ScrollView style={s.page} contentContainerStyle={s.content} testID="club-coaching">
      {session.status === "signed-out" ? (
        <SignInPrompt title="Club & coaching" body="Sign in to register a club or apply to coach." />
      ) : (
        <View style={{ gap: space.md }}>
          <ClubEntry />
          <ClubOwnerEntry />
          <CoachEntry />
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.xl, gap: space.md, paddingBottom: space.xxxl },
});

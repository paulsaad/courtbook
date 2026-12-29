import { tr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { useRouter } from "expo-router";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Card, SampleBanner } from "../../components/desk/ui";
import { useDesk } from "../../lib/desk/context";
import { teamSays, tokenFrom } from "../../lib/desk/team";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * The invitee's side (accept_club_invitation, draft 0140): paste the link the club sent. The account signed in now is
 * the one bound to the invitation; it gets NO access until someone at the club confirms it is the right person. The
 * token is used once and never stored on the phone.
 */
export default function Join() {
  const d = useDesk();
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const token = tokenFrom(text);
  const accept = async () => {
    if (!token || busy) return;
    setBusy(true); setSaid(null);
    try {
      const r = await d.source.acceptInvitation(token);
      if (r.kind === "ok") { setText(""); setSaid({ ok: true, text: "Accepted. The club will now confirm it is you; then the club's workspace opens from your profile." }); }
      else setSaid({ ok: false, text: teamSays(r.kind === "error" ? r.message : r.kind) });
    } finally { setBusy(false); }
  };
  if (d.account === null && !d.useSample) {
    return <View style={{ padding: space.lg, gap: space.md }}><Text variant="heading">Sign in first</Text><Text variant="secondary">Sign in with the account you will use at the club, then open the invitation again.</Text></View>;
  }
  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxxl }} testID="desk-join">
      {d.useSample ? <SampleBanner /> : null}
      <Text variant="heading" accessibilityRole="header">Join a club's team</Text>
      <Text variant="secondary">Paste the invitation link the club sent you. It works once. The account you are signed in with now is the one that joins.</Text>
      <TextInput value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} accessibilityLabel={tr("Invitation link")} placeholder={tr("https://matchslot.app/club-invite#…")} placeholderTextColor={color.muted}
        style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 15, color: color.ink }} />
      {text.trim() && !token ? <Text variant="caption" style={{ color: color.danger }}>That is not an invitation link.</Text> : null}
      {said ? <Card><Text variant="strong" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text></Card> : null}
      <Button label="Accept the invitation" disabled={!token} busy={busy} onPress={() => void accept()} testID="join-accept" />
      <Button variant="quiet" label="Back" onPress={() => router.back()} />
    </ScrollView>
    </KeyboardAware>
  );
}

import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, Text as RNText, View } from "react-native";
import { Image } from "expo-image";
import { Button } from "./Button";
import { AlertText, Text } from "./Text";
import { initials } from "../lib/profile";
import { color, font, MAX_FONT_SCALE } from "../lib/theme";
import {
  liveUploadDeps, PHOTO_TEXT, removePhoto, uploadPhoto, useMyPhotoVersion, usePhotoChanged, usePhotoImage, type Prepared, type UploadDeps,
} from "../lib/playerPhoto";
import { pickSquarePhoto } from "../lib/photoPicker";

/** B3: my own picture on Profile (initials when none), in the existing round frame. */
export function MyPhoto({ userId, name, style }: { userId: string; name: string | null; style: object }) {
  const v = useMyPhotoVersion(userId);
  const img = usePhotoImage(userId, v.data ?? null);
  return (
    <View style={[style, { overflow: "hidden" }]} accessible={false} testID="my-photo">
      {img.data ? <Image source={{ uri: img.data }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory" testID="my-photo-image" />
        : <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.initials}>{initials(name)}</RNText>}
    </View>
  );
}

/**
 * B3: Add / Change / Remove photo. Optional. A failed upload keeps the previous photo (the server writes only a
 * finished image); removing asks first. Offline: nothing is sent, and the player is told.
 */
export function ProfilePhotoActions({ userId, pick, deps, remove }: {
  userId: string;
  pick?: () => Promise<Prepared | null>;
  deps?: () => UploadDeps;
  remove?: () => Promise<{ ok: boolean; message?: string }>;
}) {
  const v = useMyPhotoVersion(userId);
  const changed = usePhotoChanged();
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const has = v.data != null;
  // An answer that arrives after this account was signed out or switched says nothing about the account now shown.
  const owner = useRef(userId);
  useEffect(() => { owner.current = userId; setSaid(null); setBusy(null); }, [userId]);
  const mine = (id: string) => owner.current === id;

  async function choose() {
    setSaid(null);
    const who = userId;
    let file: Prepared | null;
    try { file = await (pick ?? pickSquarePhoto)(); } catch { if (mine(who)) setSaid({ ok: false, text: PHOTO_TEXT.prepareFailed }); return; }
    if (!file || !mine(who)) return;                               // cancelled (or another account now): nothing sent
    setBusy("upload");
    const r = await uploadPhoto(file, (deps ?? liveUploadDeps)());
    changed();                                                      // whatever happened, the server's version is read again
    if (!mine(who)) return;
    setBusy(null);
    if (r.ok) setSaid({ ok: true, text: PHOTO_TEXT.saved }); else setSaid({ ok: false, text: r.message });
  }

  function confirmRemove() {
    setSaid(null);
    Alert.alert(PHOTO_TEXT.removeTitle, PHOTO_TEXT.removeBody, [
      { text: "Cancel", style: "cancel" },
      { text: PHOTO_TEXT.remove, style: "destructive", onPress: async () => {
        const who = userId;
        setBusy("remove");
        const r = await (remove ?? removePhoto)();
        changed();
        if (!mine(who)) return;
        setBusy(null);
        if (r.ok) setSaid({ ok: true, text: PHOTO_TEXT.removed }); else setSaid({ ok: false, text: r.message ?? PHOTO_TEXT.removeFailed });
      } },
    ]);
  }

  return (
    <View style={styles.actions} testID="photo-actions">
      <View style={styles.row}>
        <View style={{ flex: 1 }}><Button label={has ? PHOTO_TEXT.change : PHOTO_TEXT.add} variant="quiet" busy={busy === "upload"} disabled={!!busy} onPress={() => void choose()} testID="photo-choose" /></View>
        {has ? <View style={{ flex: 1 }}><Button label={PHOTO_TEXT.remove} variant="quiet" busy={busy === "remove"} disabled={!!busy} onPress={confirmRemove} testID="photo-remove" /></View> : null}
      </View>
      <Text variant="caption">{PHOTO_TEXT.who}</Text>
      {said ? (said.ok
        ? <Text variant="secondary" accessibilityRole="alert" testID="photo-said">{said.text}</Text>
        : <AlertText accessibilityRole="alert" testID="photo-problem">{said.text}</AlertText>) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  initials: { fontFamily: font.display, fontSize: 20, color: color.onDark },
  actions: { gap: 4 },
  row: { flexDirection: "row", gap: 8 },
});

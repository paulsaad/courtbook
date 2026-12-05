import { useEffect, useRef, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text as RNText, View } from "react-native";
import { useWindowInsets } from "../lib/insets";
import { Image } from "expo-image";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { AlertText, Text } from "./Text";
import { initials } from "../lib/profile";
import { color, font, radius, space, MAX_FONT_SCALE } from "../lib/theme";
import {
  acceptPhotoRules, liveRemoveDeps, liveUploadDeps, PHOTO_TEXT, removePhoto, uploadPhoto, useMyPendingImage, useMyPhoto, usePhotoChanged, usePhotoImage,
  type Prepared, type RemoveDeps, type UploadDeps,
} from "../lib/playerPhoto";
import { deleteTemp, pickSquarePhoto } from "../lib/photoPicker";
import { supabase } from "../lib/supabase";

/**
 * B3: my own picture on Profile (initials when none), in the existing round frame. With pre-approval (0111) the owner
 * sees a waiting picture (only the owner can read it); everyone else keeps seeing the approved one, or initials.
 */
export function MyPhoto({ userId, name, style }: { userId: string; name: string | null; style: object }) {
  const me = useMyPhoto(userId).data;
  const pending = useMyPendingImage(userId, me?.state === "pending" ? me.pending : null);
  const approved = usePhotoImage(userId, me ? me.approved : null);
  const uri = me?.state === "pending" ? pending.data ?? approved.data : approved.data;
  return (
    <View style={[style, { overflow: "hidden" }]} accessible={false} testID="my-photo">
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory" testID={uri === pending.data ? "my-photo-pending-image" : "my-photo-image"} />
        : <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.initials}>{initials(name)}</RNText>}
    </View>
  );
}

/**
 * Device test, 5 Dec (P2): the photo lives in the green Profile header. The avatar carries a camera mark and opens the photo
 * sheet; the rules and who can see it are said there, next to the actions, not on the Profile page. The actions are the
 * same component as before (ProfilePhotoActions): its account binding, single-flight and capability checks are unchanged.
 * While an upload or removal is running the sheet stays open, so its answer is shown (and nothing is cut short).
 */
export function ProfilePhotoHeader({ userId, name, avatarStyle, actions }: {
  userId: string; name: string | null; avatarStyle: object;
  /** Tests only: the picker and server seams of the actions inside the sheet. */
  actions?: Pick<Parameters<typeof ProfilePhotoActions>[0], "pick" | "deps" | "removeDeps" | "cleanup">;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openFor, setOpenFor] = useState(userId);
  if (openFor !== userId) { setOpenFor(userId); setOpen(false); setBusy(false); }   // another account: the sheet closes
  const me = useMyPhoto(userId).data;
  const has = !!me && (me.approved != null || me.pending != null);
  const insets = useWindowInsets();   // a Modal sheet covers the bars: the phone's real edges (lib/insets.ts)
  const close = () => { if (!busy) setOpen(false); };
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={has ? PHOTO_TEXT.openChange : PHOTO_TEXT.openAdd}
                 onPress={() => setOpen(true)} hitSlop={8} testID="profile-photo-open"
                 style={({ pressed }) => [styles.avatarButton, pressed && { opacity: 0.85 }]}>
        <MyPhoto userId={userId} name={name} style={avatarStyle} />
        <View style={styles.camera} testID="profile-photo-camera"><Icon name="camera" size={15} color={color.cedar} strokeWidth={2} /></View>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={close} testID="photo-sheet-backdrop" />
          <View style={[styles.sheet, { paddingBottom: space.xl + insets.bottom }]} accessibilityViewIsModal testID="photo-sheet">
            <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
              <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header" style={styles.sheetTitle}>{PHOTO_TEXT.sheetTitle}</RNText>
              <View style={styles.previewRow}><MyPhoto userId={userId} name={name} style={[avatarStyle, styles.preview]} /></View>
              <ProfilePhotoActions key={userId} userId={userId} onBusy={setBusy} {...actions} />
              <Text variant="caption" testID="photo-rules">{PHOTO_TEXT.rules}</Text>
              <Button label="Close" variant="quiet" disabled={busy} onPress={close} testID="photo-sheet-close" />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

/**
 * B3: Add / Change / Remove photo. Optional. A failed upload keeps the previous photo (the server writes only a
 * finished image); removing asks first. Offline: nothing is sent, and the player is told.
 *
 * Every write belongs to the account that started it (review of #194, 3 Dec). The operation records that account and an
 * epoch; the epoch moves on when this screen goes away or the account changes, which ends the operation: whatever is
 * pending (the picker, the preparation, the confirmation, the server's answer) can no longer act. The write itself is
 * sent with that account's own token, read from a session that must still be that account's (lib/playerPhoto.ts), so it
 * cannot reach another account even if the stored session changes while it is in flight. One operation at a time,
 * from the first tap (a ref, not the busy state, which only takes effect a render later).
 */
export function ProfilePhotoActions({ userId, pick, deps, removeDeps, cleanup, onBusy, rulesRpc }: {
  userId: string;
  /** Tests only: accept_photo_rules. */
  rulesRpc?: (fn: string) => Promise<{ error: unknown }>;
  /** Told when an upload or removal starts and ends (the photo sheet keeps itself open meanwhile). */
  onBusy?: (busy: boolean) => void;
  pick?: () => Promise<Prepared | null>;
  deps?: () => UploadDeps;
  removeDeps?: () => RemoveDeps;
  cleanup?: (uris: readonly string[] | undefined) => void;
}) {
  const mine = useMyPhoto(userId);
  const me = mine.data;
  const changed = usePhotoChanged();
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const has = !!me && (me.approved != null || me.pending != null);
  // Uploads only where every new photo is held for a moderator (0111, my_photo present). Before 0111 a photo would be
  // public at once, so Add/Change are off there; while the state is unknown (loading, error) they are off too.
  // Removing a photo stays possible everywhere.
  // Review of #194 (round 4): only on the latest read's own word. A failed refresh (even with an earlier success cached)
  // turns uploads off, and the capability is read again, successfully, just before anything is sent (choose()).
  const canUpload = mine.isSuccess && !mine.isError && me?.preapproval === true;
  // What the server says about my photo now (0111); a message from the last action takes its place until the next one.
  const status = me?.state === "pending" ? PHOTO_TEXT.pending : me?.state === "declined" ? PHOTO_TEXT.declined : null;
  // "Waiting for approval" said after an upload gives way to the server's state once that changes (approved, declined).
  useEffect(() => { setSaid((x) => (x?.text === PHOTO_TEXT.pending && me?.state !== "pending" ? null : x)); }, [me?.state]);
  useEffect(() => { onBusy?.(busy != null); }, [busy, onBusy]);
  const epoch = useRef(0);
  const running = useRef(false);
  useEffect(() => {
    epoch.current += 1;
    setSaid(null);
    setBusy(null);
    return () => { epoch.current += 1; running.current = false; };
  }, [userId]);
  const begin = () => { const e = epoch.current; return () => epoch.current === e; };
  const removeTemp = cleanup ?? deleteTemp;

  async function choose() {
    if (running.current || !canUpload) return;
    running.current = true;
    const who = userId;
    const live = begin();
    let file: Prepared | null = null;
    try {
      setSaid(null);
      try { file = await (pick ?? pickSquarePhoto)(); }
      catch { if (live()) setSaid({ ok: false, text: PHOTO_TEXT.prepareFailed }); return; }
      if (!file || !live()) return;                                 // cancelled, or the account or screen changed: nothing sent
      setBusy("upload");
      // Moderation must still be on at the server right now: a fresh, successful read, or nothing is sent.
      const now = await mine.refetch();
      if (!live()) return;
      if (now.isError || now.data?.preapproval !== true) {
        setBusy(null);
        setSaid({ ok: false, text: PHOTO_TEXT.uploadsUnavailable });
        return;
      }
      const r = await uploadPhoto(file, (deps ?? liveUploadDeps)(), who, live);
      if (!live() || ("aborted" in r && r.aborted)) return;
      changed();                                                    // whatever happened, the server's version is read again
      setBusy(null);
      if (r.ok) setSaid({ ok: true, text: r.state === "pending" ? PHOTO_TEXT.pending : PHOTO_TEXT.saved });
      else if ("rulesRequired" in r && r.rulesRequired) askRules(live);
      else setSaid({ ok: false, text: r.message });
    } finally {
      removeTemp(file?.temp);
      if (live()) { running.current = false; setBusy((b) => (b === "upload" ? null : b)); }
    }
  }

  /** #254: the one-time rules; the answer belongs to the account and screen that asked (live). */
  function askRules(live: () => boolean) {
    Alert.alert(PHOTO_TEXT.rulesTitle, `${PHOTO_TEXT.rulesAllowed}\n\n${PHOTO_TEXT.rulesNotAllowed}\n\n${PHOTO_TEXT.rulesChecks}`, [
      { text: PHOTO_TEXT.rulesNotNow, style: "cancel", onPress: () => { if (live()) setSaid({ ok: false, text: PHOTO_TEXT.rulesRequired }); } },
      { text: PHOTO_TEXT.rulesAgree, onPress: async () => {
        if (!live()) return;
        const out = await acceptPhotoRules(rulesRpc ?? ((fn) => supabase.rpc(fn) as unknown as Promise<{ error: unknown }>), live);
        if (out === "aborted" || !live()) return;
        setSaid(out === "accepted" ? { ok: true, text: PHOTO_TEXT.rulesAccepted } : { ok: false, text: PHOTO_TEXT.rulesFailed });
      } },
    ]);
  }

  function confirmRemove() {
    if (running.current) return;
    setSaid(null);
    const who = userId;
    const live = begin();
    Alert.alert(PHOTO_TEXT.removeTitle, PHOTO_TEXT.removeBody, [
      { text: "Cancel", style: "cancel" },
      { text: PHOTO_TEXT.remove, style: "destructive", onPress: async () => {
        if (!live() || running.current) return;                    // a confirmation left open across an account change does nothing
        running.current = true;
        try {
          setBusy("remove");
          const r = await removePhoto((removeDeps ?? liveRemoveDeps)(), who, live);
          if (!live() || r.aborted) return;
          changed();
          setBusy(null);
          if (r.ok) setSaid({ ok: true, text: PHOTO_TEXT.removed }); else setSaid({ ok: false, text: r.message ?? PHOTO_TEXT.removeFailed });
        } finally {
          if (live()) running.current = false;
        }
      } },
    ]);
  }

  return (
    <View style={styles.actions} testID="photo-actions">
      <View style={styles.row}>
        {canUpload ? <View style={{ flex: 1 }}><Button label={has ? PHOTO_TEXT.change : PHOTO_TEXT.add} variant="quiet" busy={busy === "upload"} disabled={!!busy} onPress={() => void choose()} testID="photo-choose" /></View> : null}
        {has ? <View style={{ flex: 1 }}><Button label={PHOTO_TEXT.remove} variant="quiet" busy={busy === "remove"} disabled={!!busy} onPress={confirmRemove} testID="photo-remove" /></View> : null}
      </View>
      {me && !me.preapproval ? <Text variant="caption" testID="photo-uploads-off">{PHOTO_TEXT.uploadsUnavailable}</Text> : null}
      <Text variant="caption">{me?.preapproval ? PHOTO_TEXT.whoChecked : PHOTO_TEXT.who}</Text>
      {said ? (said.ok
        ? <Text variant="secondary" accessibilityRole="alert" testID="photo-said">{said.text}</Text>
        : <AlertText accessibilityRole="alert" testID="photo-problem">{said.text}</AlertText>)
        : status ? <Text variant="secondary" testID={me?.state === "pending" ? "photo-pending" : "photo-declined"}>{status}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  initials: { fontFamily: font.display, fontSize: 20, color: color.onDark },
  avatarButton: { width: 64, height: 64, justifyContent: "center", alignItems: "center" },
  // The camera mark: white disc on the avatar's lower right, readable on the green header and on a photo.
  camera: { position: "absolute", right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: color.card, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: color.night },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { backgroundColor: color.ground, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: "85%", paddingTop: space.lg, paddingHorizontal: space.xl },
  sheetBody: { gap: space.md },
  sheetTitle: { fontFamily: font.display, fontSize: 22, lineHeight: 27, color: color.ink },
  previewRow: { alignItems: "center", paddingVertical: space.sm },
  preview: { width: 120, height: 120, borderRadius: 60 },
  actions: { gap: 4 },
  row: { flexDirection: "row", gap: 8 },
});

import { tr } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text as RNText, View } from "react-native";
import { useWindowInsets } from "../lib/insets";
import { Image } from "expo-image";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { AlertText, Text, arabicFace } from "./Text";
import { initials } from "../lib/profile";
import { color, font, radius, space, MAX_FONT_SCALE } from "../lib/theme";
import {
  acceptPhotoRules, liveRemoveDeps, liveUploadDeps, PHOTO_TEXT, photoKeys, removePhoto, uploadPhoto, useMyPendingImage, useMyPhoto, usePhotoChanged, usePhotoImage,
  type Prepared, type RemoveDeps, type UploadDeps,
} from "../lib/playerPhoto";
import { cropPhoto, deleteTemp, pickPhoto, takePhoto, type CameraOutcome, type CropRect, type Picked } from "../lib/photoPicker";
import { PhotoCropper } from "./PhotoCropper";
import { File } from "expo-file-system";
import { supabase } from "../lib/supabase";
import { PHOTOS_UNAVAILABLE, cameraInBinary, photoUploadsOn } from "../lib/photoSwitch";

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
        : <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.initials, arabicFace(styles.initials)]}>{initials(name)}</RNText>}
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
      <Pressable accessibilityRole="button" accessibilityLabel={photoUploadsOn() ? (has ? PHOTO_TEXT.openChange : PHOTO_TEXT.openAdd) : has ? "Profile photo. Remove your photo" : "Profile photo"}
                 onPress={() => setOpen(true)} hitSlop={8} testID="profile-photo-open"
                 style={({ pressed }) => [styles.avatarButton, pressed && { opacity: 0.85 }]}>
        <MyPhoto userId={userId} name={name} style={avatarStyle} />
        {/* the camera mark offers a photo: shown only while uploads are on (Paul, 13 Dec: off until activation) */}
        {photoUploadsOn() ? <View style={styles.camera} testID="profile-photo-camera"><Icon name="camera" size={15} color={color.cedar} strokeWidth={2} /></View> : null}
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={close} testID="photo-sheet-backdrop" />
          {/* Device test 5 Dec: minimal. A title, the photo, the actions, one status line when something happens.
              No explanatory paragraphs: the rules are the one-time step before the first upload (#254, #279). */}
          <View style={[styles.sheet, { paddingBottom: space.xl + insets.bottom }]} accessibilityViewIsModal testID="photo-sheet">
            <View style={styles.sheetHead}>
              <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header" style={[styles.sheetTitle, arabicFace(styles.sheetTitle)]}>{PHOTO_TEXT.sheetTitle}</RNText>
              <Pressable accessibilityRole="button" accessibilityLabel={tr("Close")} accessibilityState={{ disabled: busy }} disabled={busy}
                         onPress={close} hitSlop={8} style={[styles.closeButton, busy && { opacity: 0.4 }]} testID="photo-sheet-close">
                <Icon name="close" size={22} color={color.ink} />
              </Pressable>
            </View>
            <ProfilePhotoActions key={userId} userId={userId} onBusy={setBusy} onSaved={() => setOpen(false)} preview={{ name, style: avatarStyle }} {...actions} />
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
export function ProfilePhotoActions({ userId, pick, pickRaw, camera, hasCamera, crop, rulesAccepted, deps, removeDeps, cleanup, onBusy, onSaved, preview, rulesRpc }: {
  userId: string;
  /** 18 Dec (photo UX): told after a photo was saved (the sheet then closes: the new photo is the answer). */
  onSaved?: () => void;
  /** In the photo sheet: the photo shown above the buttons (the chosen one, marked "not saved yet", while it is sent). */
  preview?: { name: string | null; style: object };
  /** Tests only: accept_photo_rules. */
  rulesRpc?: (fn: string) => Promise<{ error: unknown }>;
  /** Told when an upload or removal starts and ends (the photo sheet keeps itself open meanwhile). */
  onBusy?: (busy: boolean) => void;
  /** Tests only, the older seam: a photo already prepared (no crop screen). */
  pick?: (onPicked?: (uri: string) => void) => Promise<Prepared | null>;
  /** Tests only: the picker (upright working copy), the crop, and whether the rules are accepted already. */
  pickRaw?: () => Promise<Picked | null>;
  /** Tests only: the camera, and whether this binary has it (cameraInBinary). */
  camera?: () => Promise<CameraOutcome>;
  hasCamera?: boolean;
  crop?: (p: Picked, r: CropRect) => Promise<Prepared>;
  rulesAccepted?: () => Promise<boolean | null>;
  deps?: () => UploadDeps;
  removeDeps?: () => RemoveDeps;
  cleanup?: (uris: readonly string[] | undefined) => void;
}) {
  const mine = useMyPhoto(userId);
  const me = mine.data;
  const client = useQueryClient();
  const changed = usePhotoChanged();
  // what is happening now, said on the button at once (device test 5 Dec: taps seemed to do nothing for seconds)
  const [busy, setBusy] = useState<"opening" | "preparing" | "upload" | "remove" | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);   // the picked photo, shown as NOT saved until the server answers
  // 18 Dec (WS2): the crop screen, while the person chooses the square; resolved by Use photo / Choose another / Cancel
  const [cropping, setCropping] = useState<Picked | null>(null);
  const cropAnswer = useRef<((a: { use: CropRect } | "another" | "cancel") => void) | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const has = !!me && (me.approved != null || me.pending != null);
  // 18 Dec (photo UX): whether this account agreed to the photo rules, read when the sheet opens. false: two short lines
  // ("By adding a photo, you agree to our Photo rules.") above "Add photo", and that tap is the agreement. null: the server decides.
  const rules = useQuery({ queryKey: ["photo-rules", userId], queryFn: () => (rulesAccepted ?? readRulesAccepted)(), staleTime: 60_000, enabled: photoUploadsOn() });
  const mustAgree = rules.data === false;
  const [showRules, setShowRules] = useState(false);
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
    setChosen(null);
    setCropping(null);
    return () => { epoch.current += 1; running.current = false; cropAnswer.current?.("cancel"); };
  }, [userId]);
  const begin = () => { const e = epoch.current; return () => epoch.current === e; };
  const removeTemp = cleanup ?? deleteTemp;

  const withCamera = hasCamera ?? cameraInBinary();
  async function choose(source: "library" | "camera" = "library") {
    if (running.current || !photoUploadsOn()) return;   // no upload path at all while uploads are off
    running.current = true;
    const who = userId;
    const live = begin();
    let file: Prepared | null = null;
    try {
      setSaid(null);
      setBusy("opening");
      // Not confirmed yet (still loading, a failed read, or a server without moderation): read it again now, and open
      // the picker only on a fresh, successful "moderation on". Otherwise say so at once (5 Dec: never a silent tap).
      // canUpload is this render's view; a refresh that failed a moment ago may not have re-rendered yet (CI race,
      // 11 Dec). The query cache's own latest state is read too, at the tap: both must say "moderation on".
      const latest = client.getQueryState(photoKeys.mine(userId ?? ""));
      const cachedOk = latest?.status === "success" && (latest.data as { preapproval?: boolean } | undefined)?.preapproval === true;
      if (!canUpload || !cachedOk) {
        const fresh = await mine.refetch();
        if (!live()) return;
        if (fresh.isError || fresh.data?.preapproval !== true) { setBusy(null); setSaid({ ok: false, text: PHOTO_TEXT.uploadsUnavailable }); return; }
      }
      // 18 Dec (photo UX): the first photo's "Add photo" tap, under "By adding a photo, you agree to our Photo rules.", is the agreement:
      // recorded on the server before the picker opens. Unknown: the server checks at upload (403 → the line is shown).
      const accepted = rules.data ?? (await (rulesAccepted ?? readRulesAccepted)());
      if (!live()) return;
      if (accepted === false) {
        const out = await acceptPhotoRules(rulesRpc ?? (async () => await supabase.rpc("accept_photo_rules")), live);
        if (out === "aborted" || !live()) return;
        if (out !== "accepted") { setBusy(null); setSaid({ ok: false, text: PHOTO_TEXT.rulesFailed }); return; }
        client.setQueryData(["photo-rules", who], true);
      }
      if (pick) {
        const picked = (uri: string) => { if (live()) { setChosen(uri); setBusy("preparing"); } };
        try { file = await pick(picked); }
        catch { if (live()) { setChosen(null); setSaid({ ok: false, text: PHOTO_TEXT.prepareFailed }); } return; }
      } else {
        // pick → crop and preview → prepare; "Choose another" picks again; Cancel ends with nothing sent
        for (;;) {
          let raw: Picked | null;
          try {
            if (source === "camera") {
              const c = await (camera ?? takePhoto)();
              if (c && "refused" in c) { if (live()) setSaid({ ok: false, text: CAMERA_REFUSED }); return; }
              raw = c ? c.photo : null;
            } else raw = await (pickRaw ?? pickPhoto)();
          }
          catch { if (live()) setSaid({ ok: false, text: PHOTO_TEXT.prepareFailed }); return; }
          if (!raw || !live()) { if (raw) removeTemp(raw.temp); return; }
          setBusy(null);
          setCropping(raw);
          const answer = await new Promise<{ use: CropRect } | "another" | "cancel">((res) => { cropAnswer.current = res; });
          cropAnswer.current = null;
          if (!live()) { removeTemp(raw.temp); return; }
          setCropping(null);
          if (answer === "cancel") { removeTemp(raw.temp); return; }
          if (answer === "another") { removeTemp(raw.temp); setBusy("opening"); continue; }
          setBusy("preparing");
          try { file = await (crop ?? cropPhoto)(raw, answer.use); }
          catch { removeTemp(raw.temp); if (live()) setSaid({ ok: false, text: PHOTO_TEXT.prepareFailed }); return; }
          setChosen(file.uri);
          break;
        }
      }
      if (!file || !live()) return;                                 // cancelled, or the account or screen changed: nothing sent
      setChosen((c) => c ?? file!.uri);
      setBusy("upload");
      // Moderation must still be on at the server right now: a fresh, successful read, or nothing is sent.
      const now = await mine.refetch();
      if (!live()) return;
      if (now.isError || now.data?.preapproval !== true) {
        setBusy(null);
        setChosen(null);
        setSaid({ ok: false, text: PHOTO_TEXT.uploadsUnavailable });
        return;
      }
      const r = await uploadPhoto(file, (deps ?? liveUploadDeps)(), who, live);
      if (!live() || ("aborted" in r && r.aborted)) return;
      // 18 Dec (WS2): shown at once. The saved version's picture is the file just sent (the server re-encodes the same
      // image), so it goes straight into the cache under its new version; the server's own copy replaces it on the next read.
      if (r.ok && r.state === "approved") {
        try {
          const b64 = await new File(file.uri).base64();
          client.setQueryData(photoKeys.image(who, who, r.version), `data:image/jpeg;base64,${b64}`);
          client.setQueryData(photoKeys.mine(who), (m: unknown) => (m && typeof m === "object" ? { ...(m as object), state: "approved", approved: r.version, pending: null, declined: null } : m));
        } catch { /* best effort: the read below brings it anyway */ }
      }
      changed();                                                    // whatever happened, the server's version is read again
      setBusy(null);
      setChosen(null);                                              // from now on the photo shown is the server's (never an unsaved one)
      if (r.ok) { setSaid({ ok: true, text: r.state === "pending" ? PHOTO_TEXT.pending : PHOTO_TEXT.saved }); if (r.state !== "pending") onSaved?.(); }
      else if ("rulesRequired" in r && r.rulesRequired) { client.setQueryData(["photo-rules", who], false); setSaid({ ok: false, text: PHOTO_TEXT.rulesRequired }); }
      else setSaid({ ok: false, text: r.message });
    } finally {
      removeTemp(file?.temp);
      if (live()) { running.current = false; setBusy((b) => (b === "remove" ? b : null)); setChosen(null); }
    }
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

  // 18 Dec (photo UX): a spinner on the button while the picker opens; one word while saving or removing
  const working = busy === "preparing" || busy === "upload" ? PHOTO_TEXT.saving : busy === "remove" ? PHOTO_TEXT.removing : null;
  if (cropping) {
    return <PhotoCropper photo={cropping} onUse={(r) => cropAnswer.current?.({ use: r })} onAnother={() => cropAnswer.current?.("another")} onCancel={() => cropAnswer.current?.("cancel")} />;
  }
  return (
    <View style={styles.actions} testID="photo-actions">
      {preview ? (
        <View style={styles.previewRow}>
          {chosen ? (
            <View style={[preview.style, styles.preview, { overflow: "hidden" }]} accessible accessibilityRole="image" accessibilityLabel={tr("The photo you chose, not yet saved")} testID="photo-chosen">
              <Image source={{ uri: chosen }} style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} contentFit="cover" cachePolicy="memory" />
            </View>
          ) : <MyPhoto userId={userId} name={preview.name} style={[preview.style, styles.preview]} />}
        </View>
      ) : null}
      {photoUploadsOn() ? (
        <>
          {mustAgree ? (
            <View style={styles.rulesBox} testID="photo-rules-line">
              <Text variant="secondary" style={styles.statusLine}>{PHOTO_TEXT.firstLine}</Text>
              <Text variant="secondary" style={styles.statusLine}>
                {PHOTO_TEXT.consentLead}
                <Text accessibilityRole="link" onPress={() => setShowRules((x) => !x)} style={styles.rulesLink} testID="photo-rules-more">{PHOTO_TEXT.fullRules}</Text>.
              </Text>
              {showRules ? (
                <View style={{ gap: space.xs }} testID="photo-rules-full">
                  <Text variant="secondary">{PHOTO_TEXT.rulesAllowed}</Text>
                  <Text variant="secondary">{PHOTO_TEXT.rulesNotAllowed}</Text>
                  <Text variant="secondary">{PHOTO_TEXT.rulesChecks}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <PhotoButton label={withCamera && !mustAgree ? CHOOSE_FROM_LIBRARY : has ? PHOTO_TEXT.change : PHOTO_TEXT.add}
                       busy={busy === "opening" || busy === "preparing" || busy === "upload"}
                       disabled={!!busy} onPress={() => void choose("library")} testID="photo-choose" />
          {withCamera ? <Button variant="secondary" label={TAKE_PHOTO} disabled={!!busy} onPress={() => void choose("camera")} testID="photo-camera" /> : null}
        </>
      ) : (
        // 0.9.0 (Paul, 13 Dec): uploads off until staging qualification and activation; the website says the same words
        <Text variant="secondary" style={styles.statusLine} testID="photo-unavailable">{PHOTOS_UNAVAILABLE}</Text>
      )}
      {has ? <Button label={PHOTO_TEXT.remove} variant="danger" busy={busy === "remove"} disabled={!!busy} onPress={confirmRemove} testID="photo-remove" /> : null}
      {working ? <Text variant="secondary" style={styles.statusLine} accessibilityLiveRegion="polite" testID="photo-working">{working}</Text>
        : said ? (said.ok
          ? <Text variant="secondary" style={styles.statusLine} accessibilityRole="alert" testID="photo-said">{said.text}</Text>
          : <AlertText style={styles.statusLine} accessibilityRole="alert" testID="photo-problem">{said.text}</AlertText>)
        : status ? <Text variant="secondary" style={styles.statusLine} testID={me?.state === "pending" ? "photo-pending" : "photo-declined"}>{status}</Text> : null}
    </View>
  );
}

/** The photo action: emerald, camera icon, white words (device test 5 Dec: it read as plain text before). */
function PhotoButton({ label, busy, disabled, onPress, testID }: { label: string; busy: boolean; disabled: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy, disabled }} disabled={disabled}
               onPress={onPress} style={({ pressed }) => [styles.photoButton, (disabled && !busy) && { opacity: 0.5 }, pressed && { opacity: 0.85 }]} testID={testID}>
      {busy ? <ActivityIndicator color={color.onDark} /> : <Icon name="camera" size={20} color={color.onDark} strokeWidth={2} />}
      <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.photoButtonText}>{label}</RNText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  initials: { fontFamily: font.display, fontSize: 22, color: color.cedarDeep },   // A+: initials on the emerald tint
  avatarButton: { width: 64, height: 64, justifyContent: "center", alignItems: "center" },
  // The camera mark: white disc on the avatar's lower right, readable on the green header and on a photo.
  camera: { position: "absolute", right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: color.card, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: color.night },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { backgroundColor: color.ground, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: "85%", paddingTop: space.lg, paddingHorizontal: space.xl },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.sm },
  sheetTitle: { fontFamily: font.display, fontSize: 20, lineHeight: 25, color: color.ink },
  closeButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  previewRow: { alignItems: "center", paddingBottom: space.md },
  preview: { width: 96, height: 96, borderRadius: 48 },
  actions: { gap: space.sm },
  photoButton: { minHeight: 52, borderRadius: radius.md + 2, backgroundColor: color.cedar, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: 20 },
  photoButtonText: { fontFamily: font.semibold, fontSize: 16, color: color.onDark },
  statusLine: { textAlign: "center", paddingTop: 2 },
  rulesBox: { gap: space.xs, alignItems: "center", paddingBottom: space.xs },
  rulesLink: { color: color.cedar, fontFamily: font.semibold, textDecorationLine: "underline" },
});

/** 18 Dec (WS2): the camera, in a binary that has it (the next native build). */
export const TAKE_PHOTO = "Take a photo";
export const CHOOSE_FROM_LIBRARY = "Choose from your photos";
export const CAMERA_REFUSED = "Camera access is off for MatchSlot. You can allow it in your phone's Settings, or choose from your photos.";

/** Whether this account accepted the photo rules (0117 photo_rules_accepted); null when unknown (the upload asks then). */
async function readRulesAccepted(): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.rpc("photo_rules_accepted");
    return error ? null : data === true ? true : data === false ? false : null;
  } catch { return null; }
}

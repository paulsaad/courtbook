import { tr } from "../lib/i18n";
import { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, View, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { Image } from "expo-image";
import { Button } from "./Button";
import { Text } from "./Text";
import { clampView, rectOf, zoomBy, type View as Crop } from "../lib/photoCrop";
import type { CropRect, Picked } from "../lib/photoPicker";
import { color, space } from "../lib/theme";

/**
 * 18 Dec (WS2): crop and preview, inside the photo sheet. Drag to move, pinch to zoom; the round preview beside it is
 * exactly what others will see. Plain React Native gestures (PanResponder): nothing native beyond the installed builds,
 * so this ships by update. Buttons: Use photo / Cancel (18 Dec photo UX: "Choose another" removed). Not saved until "Use photo".
 */
export const CROP_TEXT = {
  hint: "Drag and pinch to fit.",
  use: "Use photo",
  another: "Choose another",
  cancel: "Cancel",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
} as const;

const dist = (e: GestureResponderEvent) => {
  const t = e.nativeEvent.touches;
  return t.length >= 2 ? Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY) : 0;
};

export function PhotoCropper({ photo, onUse, onAnother, onCancel }: {
  photo: Picked; onUse: (r: CropRect) => void; onAnother: () => void; onCancel: () => void;
}) {
  const { width: screen, height: tall } = useWindowDimensions();
  // small phones: the square shrinks so the whole screen (preview, zoom, three actions) fits the sheet without scrolling
  const V = Math.round(Math.max(160, Math.min(screen - 2 * space.xl, 300, tall * 0.85 - 400)));
  const { width: w, height: h } = photo;
  const [view, setView] = useState<Crop>({ z: 1, tx: 0, ty: 0 });
  const live = useRef(view); live.current = view;
  const start = useRef({ view, pinch: 0 });
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => { start.current = { view: live.current, pinch: dist(e) }; },
    onPanResponderMove: (e, g) => {
      const d = dist(e);
      if (d > 0) {
        if (start.current.pinch === 0) { start.current = { view: live.current, pinch: d }; return; }   // second finger arrived
        setView(zoomBy(start.current.view, d / start.current.pinch, V, w, h));
      } else {
        if (start.current.pinch !== 0) { start.current = { view: live.current, pinch: 0 }; return; }   // back to one finger
        const s = start.current.view;
        setView(clampView({ z: s.z, tx: s.tx + g.dx, ty: s.ty + g.dy }, V, w, h));
      }
    },
    onPanResponderTerminationRequest: () => false,
  }), [V, w, h]);

  const s = (V / Math.min(w, h)) * view.z;
  const imgStyle = { position: "absolute" as const, width: w * s, height: h * s, left: (V - w * s) / 2 + view.tx, top: (V - h * s) / 2 + view.ty };
  // the round preview, at 72 px: the same picture as the square, scaled
  const P = 72, k = P / V;
  const prevStyle = { position: "absolute" as const, width: w * s * k, height: h * s * k, left: ((V - w * s) / 2 + view.tx) * k, top: ((V - h * s) / 2 + view.ty) * k };
  return (
    <View style={styles.wrap} testID="photo-cropper">
      <View style={[styles.frame, { width: V, height: V }]} {...responder.panHandlers}
            accessible accessibilityRole="adjustable" accessibilityLabel={tr("Photo crop. Drag to move, pinch to zoom.")}
            accessibilityActions={[{ name: "increment", label: CROP_TEXT.zoomIn }, { name: "decrement", label: CROP_TEXT.zoomOut }]}
            onAccessibilityAction={(e) => setView(zoomBy(view, e.nativeEvent.actionName === "increment" ? 1.25 : 0.8, V, w, h))}
            testID="photo-crop-frame">
        <Image source={{ uri: photo.uri }} style={imgStyle} contentFit="fill" cachePolicy="none" />
        <View pointerEvents="none" style={[styles.ring, { width: V, height: V, borderRadius: V / 2 }]} />
      </View>
      <View style={styles.previewRow}>
        <View style={styles.preview} accessible accessibilityRole="image" accessibilityLabel={tr("Preview of your profile photo")} testID="photo-crop-preview">
          <Image source={{ uri: photo.uri }} style={prevStyle} contentFit="fill" cachePolicy="none" />
        </View>
        <Text variant="secondary" style={{ flex: 1 }}>{CROP_TEXT.hint}</Text>
      </View>
      <View style={styles.zoomRow}>
        <Button variant="secondary" label={CROP_TEXT.zoomOut} onPress={() => setView(zoomBy(view, 0.8, V, w, h))} testID="photo-zoom-out" />
        <Button variant="secondary" label={CROP_TEXT.zoomIn} onPress={() => setView(zoomBy(view, 1.25, V, w, h))} testID="photo-zoom-in" />
      </View>
      <Button label={CROP_TEXT.use} onPress={() => onUse(rectOf(view, V, w, h))} testID="photo-crop-use" />
      {/* 18 Dec (photo UX): Use photo or Cancel; Cancel returns to the sheet, where choosing again is one tap */}
      <Button variant="secondary" label={CROP_TEXT.cancel} onPress={onCancel} testID="photo-crop-cancel" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm, alignItems: "stretch" },
  frame: { alignSelf: "center", overflow: "hidden", backgroundColor: color.ink },
  ring: { position: "absolute", left: 0, top: 0, borderWidth: 2, borderColor: "rgba(255,255,255,0.9)" },
  previewRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingTop: space.xs },
  preview: { width: 72, height: 72, borderRadius: 36, overflow: "hidden", backgroundColor: color.ink },
  zoomRow: { flexDirection: "row", gap: space.sm, justifyContent: "center", flexWrap: "wrap" },
});

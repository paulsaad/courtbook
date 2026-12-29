import { useState } from "react";
import { View } from "react-native";
import { Image } from "expo-image";
import { Icon } from "./Icon";
import { color } from "../lib/theme";
import { useSession } from "../lib/session";
import { useMyPhoto, usePhotoImage } from "../lib/playerPhoto";

/** Same box as the other tab icons (TabIcon, size 25), so labels line up. */
export const TAB_ICON_SIZE = 25;

/**
 * Profile tab (Paul, 23 Dec, WS2): the signed-in player's APPROVED photo as a round avatar; the generic person icon when
 * there is none. Only the approved version is shown here (a picture still waiting for the check stays on Profile, seen
 * by the owner only). It follows the same reads as Profile (useMyPhoto + usePhotoImage), so a change or a removal that
 * Profile sees is seen here at once (usePhotoChanged re-reads my-photo for both).
 *
 * Never another account's picture: both reads answer only while `userId` is the session's account, the image key holds
 * the viewer, and the whole query cache is cleared when the account changes (lib/session.tsx). Signed out or loading:
 * the icon. A read that fails, or an image that cannot be drawn, falls back to the icon (no broken image, no spinner).
 *
 * States, as for the other tabs: selected = a 2 pt emerald ring (the icons become filled emerald), not selected = a
 * hairline ring in the inactive ink. The label below keeps its usual weight and colour.
 */
export function ProfileTabIcon({ focused }: { focused: boolean }) {
  const s = useSession();
  const userId = s.status === "signed-in" ? s.session.user.id : null;
  const me = useMyPhoto(userId).data;
  const img = usePhotoImage(userId, me ? me.approved : null);
  const [broken, setBroken] = useState<string | null>(null);
  const uri = userId && img.data && img.data !== broken ? img.data : null;
  if (!uri) {
    return (
      <View style={{ alignItems: "center" }} testID="profile-tab-icon">
        <Icon name={focused ? "personFill" : "person"} color={focused ? color.cedar : color.ink3} size={TAB_ICON_SIZE} />
      </View>
    );
  }
  return (
    <View
      testID={focused ? "profile-tab-avatar-selected" : "profile-tab-avatar"}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        width: TAB_ICON_SIZE, height: TAB_ICON_SIZE, borderRadius: TAB_ICON_SIZE / 2, overflow: "hidden",
        borderWidth: focused ? 2 : 1, borderColor: focused ? color.cedar : color.ink3, backgroundColor: color.line,
      }}
    >
      <Image
        source={{ uri }}
        recyclingKey={userId}
        style={{ width: "100%", height: "100%" }}
        contentFit="cover"
        cachePolicy="memory"
        onError={() => setBroken(uri)}
        testID="profile-tab-avatar-image"
      />
    </View>
  );
}

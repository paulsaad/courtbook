/**
 * 19 Dec (Paul): the account picture in the top bar follows the profile photo at once. The profile page announces
 * each change of the signed-in player's own photo in this tab; the top bar (TabBar) listens. Another tab or device
 * catches up on its next read (every navigation, as the bar already does for its counts).
 */
export const MY_PHOTO_CHANGED_EVENT = "matchslot:my-photo-changed";
export type MyPhotoChange = { userId: string; version: number | null };

export function announceMyPhoto(change: MyPhotoChange): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<MyPhotoChange>(MY_PHOTO_CHANGED_EVENT, { detail: change }));
}

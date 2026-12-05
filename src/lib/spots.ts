/** Spots on a game, the shared words and red role (standards v1.2): red only when it is urgent (the last spot). */
export function spotsLabel(spots: number, joined: boolean): { text: string; urgent: boolean } {
  if (joined) return { text: "Joined", urgent: false };
  if (spots <= 0) return { text: "Full", urgent: false };
  return spots === 1 ? { text: "1 spot left", urgent: true } : { text: `${spots} spots open`, urgent: false };
}

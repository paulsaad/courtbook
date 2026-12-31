/** Up to two initials for an avatar, from a name or (without one) an email address. Never empty: "?" as a last resort. */
export function initialsOf(nameOrEmail: string | null | undefined): string {
  const s = (nameOrEmail ?? "").trim();
  if (!s) return "?";
  const base = s.includes("@") ? s.split("@")[0].replace(/[._-]+/g, " ") : s;
  const words = base.split(/\s+/).filter(Boolean);
  const letters = (words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]]).map((w) => [...w][0] ?? "");
  return letters.join("").toUpperCase() || "?";
}

/**
 * MatchSlot's own equipment sports icons (Direction A+, approved 13 Dec): drawn on Phosphor's 256 grid with its regular
 * stroke (16), round caps and joins, so they sit beside the interface icons. The app uses the same paths
 * (SHARED-VISUAL-SPEC-090 §4). A sport shown alone carries its name; beside its name it is decorative.
 * An unknown or new catalogue sport falls back to the tennis ball outline (never a missing icon).
*/
const PATHS: Record<string, string> = {
  padel: '<path d="M128 24c-37 0-66 27-66 64 0 26 13 46 32 58l10 6v28h48v-28l10-6c19-12 32-32 32-58 0-37-29-64-66-64z"/><path d="M104 180v28a24 24 0 0 0 48 0v-28"/><circle cx="104" cy="76" r="9" fill="currentColor" stroke="none"/><circle cx="152" cy="76" r="9" fill="currentColor" stroke="none"/><circle cx="128" cy="104" r="9" fill="currentColor" stroke="none"/><circle cx="104" cy="128" r="9" fill="currentColor" stroke="none"/><circle cx="152" cy="128" r="9" fill="currentColor" stroke="none"/>',
  tennis: '<circle cx="128" cy="128" r="96"/><path d="M60 60c34 34 34 102 0 136M196 60c-34 34-34 102 0 136"/>',
  football: '<circle cx="128" cy="128" r="96"/><path d="M128 88l38 28-14 44h-48l-14-44z"/><path d="M128 88V34M166 116l50-16M152 160l30 44M104 160l-30 44M90 116l-50-16"/>',
  basketball: '<circle cx="128" cy="128" r="96"/><path d="M32 128h192M128 32v192"/><path d="M60 60c26 18 40 42 40 68s-14 50-40 68M196 60c-26 18-40 42-40 68s14 50 40 68"/>',
  volleyball: '<circle cx="128" cy="128" r="96"/><path d="M128 32c-28 30-28 66 0 96M128 128c40 4 70 26 82 52M128 128c-26 30-60 42-94 38"/><path d="M60 62c28 4 52 22 68 66M224 116c-28-4-60 4-96 12M88 214c4-30 20-58 40-86"/>',
  squash: '<ellipse cx="112" cy="88" rx="56" ry="66"/><path d="M134 150l42 82"/><path d="M76 70h72M70 100h84M84 130h56M112 26v122"/><circle cx="200" cy="64" r="16"/>',
  badminton: '<path d="M100 196l-28-148h112l-28 148"/><path d="M128 48v148M86 120h84M78 84h100"/><path d="M96 196h64v4a32 32 0 0 1-64 0z"/>',
  table_tennis: '<circle cx="110" cy="110" r="70"/><path d="M160 160l50 50"/><path d="M196 196l16 16" stroke-width="28"/><circle cx="204" cy="56" r="18"/>',
};

export function SportIcon({ sport, size = 20, className = "", label }: { sport: string; size?: number; className?: string; label?: string }) {
  const d = PATHS[sport] ?? PATHS.tennis;
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" stroke="currentColor" strokeWidth={16} strokeLinecap="round" strokeLinejoin="round"
      className={`shrink-0 ${className}`} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} data-sport={sport}
      dangerouslySetInnerHTML={{ __html: d }} />
  );
}
export const SPORT_ICON_CODES = Object.keys(PATHS);

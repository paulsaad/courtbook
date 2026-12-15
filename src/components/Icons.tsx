import { PH } from "./phosphor";

/**
 * Interface icons (Direction A+, approved 13 Dec): Phosphor 2.1, regular weight; the fill weight marks a selected state
 * (the active tab, a favourite). Colour comes from currentColor. Decorative: the control around an icon carries the
 * label. The path data is Phosphor's own (./phosphor.ts, MIT), static, never built from input.
 */
type P = { size?: number; className?: string; filled?: boolean };
export type PhName = keyof typeof PH;

export function Ph({ name, size = 24, className = "", filled = false }: P & { name: PhName }) {
  const icon = PH[name];
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true"
      data-icon={name} dangerouslySetInnerHTML={{ __html: filled ? icon.fill : icon.regular }} />
  );
}

const make = (name: PhName) => {
  const C = ({ size = 24, className = "", filled = false }: P) => <Ph name={name} size={size} className={className} filled={filled} />;
  C.displayName = `Icon(${name})`;
  return C;
};

export const IconHome = make("house");
export const IconCourt = make("court-basketball");
export const IconCalendar = make("calendar-blank");
export const IconUser = make("user-circle");
export const IconUsers = make("users-three");
export const IconRacket = make("tennis-ball");
export const IconCoach = make("chalkboard-teacher");
export const IconChat = make("chat-circle");
export const IconBell = make("bell");
export const IconSearch = make("magnifying-glass");
export const IconPin = make("map-pin");
export const IconHeart = make("heart");
export const IconChevron = make("caret-right");
export const IconChevronDown = make("caret-down");
export const IconBack = make("caret-left");
// D9 admin dashboard (6 Dec): payments, reports, photos, account deletions
export const IconCard = make("credit-card");
export const IconFlag = make("flag");
export const IconCamera = make("camera");
export const IconUserOff = make("user-minus");
export const IconClock = make("clock");
export const IconCoins = make("coins");
export const IconCalendarX = make("calendar-x");
export const IconCheck = make("check-circle");
export const IconInfo = make("info");

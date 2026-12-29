import type { ComponentType } from "react";
import type { IconProps, IconWeight } from "phosphor-react-native";
import { HouseIcon } from "phosphor-react-native/src/icons/House";
import { CourtBasketballIcon } from "phosphor-react-native/src/icons/CourtBasketball";
import { CalendarBlankIcon } from "phosphor-react-native/src/icons/CalendarBlank";
import { CalendarXIcon } from "phosphor-react-native/src/icons/CalendarX";
import { UserCircleIcon } from "phosphor-react-native/src/icons/UserCircle";
import { UserIcon } from "phosphor-react-native/src/icons/User";
import { BellIcon } from "phosphor-react-native/src/icons/Bell";
import { DeviceMobileSpeakerIcon } from "phosphor-react-native/src/icons/DeviceMobileSpeaker";
import { MapPinIcon } from "phosphor-react-native/src/icons/MapPin";
import { CaretRightIcon } from "phosphor-react-native/src/icons/CaretRight";
import { CaretDownIcon } from "phosphor-react-native/src/icons/CaretDown";
import { CaretLeftIcon } from "phosphor-react-native/src/icons/CaretLeft";
import { XIcon } from "phosphor-react-native/src/icons/X";
import { CheckIcon } from "phosphor-react-native/src/icons/Check";
import { CheckCircleIcon } from "phosphor-react-native/src/icons/CheckCircle";
import { PlusIcon } from "phosphor-react-native/src/icons/Plus";
import { MinusIcon } from "phosphor-react-native/src/icons/Minus";
import { PaperPlaneRightIcon } from "phosphor-react-native/src/icons/PaperPlaneRight";
import { ChatCircleIcon } from "phosphor-react-native/src/icons/ChatCircle";
import { ClockIcon } from "phosphor-react-native/src/icons/Clock";
import { UsersThreeIcon } from "phosphor-react-native/src/icons/UsersThree";
import { ChalkboardTeacherIcon } from "phosphor-react-native/src/icons/ChalkboardTeacher";
import { InfoIcon } from "phosphor-react-native/src/icons/Info";
import { NavigationArrowIcon } from "phosphor-react-native/src/icons/NavigationArrow";
import { HeartIcon } from "phosphor-react-native/src/icons/Heart";
import { MagnifyingGlassIcon } from "phosphor-react-native/src/icons/MagnifyingGlass";
import { WifiSlashIcon } from "phosphor-react-native/src/icons/WifiSlash";
import { WarningCircleIcon } from "phosphor-react-native/src/icons/WarningCircle";
import { CameraIcon } from "phosphor-react-native/src/icons/Camera";
import { FlagIcon } from "phosphor-react-native/src/icons/Flag";
import { ProhibitIcon } from "phosphor-react-native/src/icons/Prohibit";
import { CoinsIcon } from "phosphor-react-native/src/icons/Coins";
import { ShareNetworkIcon } from "phosphor-react-native/src/icons/ShareNetwork";
import { ListBulletsIcon } from "phosphor-react-native/src/icons/ListBullets";
import { MapTrifoldIcon } from "phosphor-react-native/src/icons/MapTrifold";
import { GearSixIcon } from "phosphor-react-native/src/icons/GearSix";
import { QuestionIcon } from "phosphor-react-native/src/icons/Question";
import { SignOutIcon } from "phosphor-react-native/src/icons/SignOut";
import { SlidersHorizontalIcon } from "phosphor-react-native/src/icons/SlidersHorizontal";
import { ShieldCheckIcon } from "phosphor-react-native/src/icons/ShieldCheck";
import { color as palette } from "../lib/theme";
import { isArabic } from "../lib/i18n";

/**
 * Icons (Direction A+, shared visual specification §4): Phosphor 2.1 (MIT) through phosphor-react-native, the same
 * icon per meaning as the website (`@phosphor-icons/react`). Regular weight by default; the selected tab and a chosen
 * favourite use the fill weight. Decorative: the control that holds an icon carries the accessible label. Nothing is
 * mirrored (English, left to right, also on Arabic-language phones).
 *
 * The names are the app's meanings, so call sites never name a Phosphor icon directly.
 */
const MAP = {
  home: [HouseIcon, "regular"],
  court: [CourtBasketballIcon, "regular"],              // Courts tab (spec §4)
  calendar: [CalendarBlankIcon, "regular"],
  calendarX: [CalendarXIcon, "regular"],                // cancel booking
  person: [UserCircleIcon, "regular"],                  // Profile tab
  user: [UserIcon, "regular"],                          // name rows
  bell: [BellIcon, "regular"],                          // notifications
  pin: [MapPinIcon, "regular"],                         // area, address
  chevronRight: [CaretRightIcon, "regular"],
  chevronDown: [CaretDownIcon, "regular"],
  back: [CaretLeftIcon, "regular"],
  close: [XIcon, "regular"],
  check: [CheckIcon, "regular"],
  checkCircle: [CheckCircleIcon, "regular"],            // confirmed status
  plus: [PlusIcon, "regular"],
  minus: [MinusIcon, "regular"],
  send: [PaperPlaneRightIcon, "regular"],
  chat: [ChatCircleIcon, "regular"],                    // messages
  clock: [ClockIcon, "regular"],                        // time, cutoff
  players: [UsersThreeIcon, "regular"],                 // Games tab
  coach: [ChalkboardTeacherIcon, "regular"],            // coaches
  info: [InfoIcon, "regular"],
  compass: [NavigationArrowIcon, "regular"],            // Near me
  heart: [HeartIcon, "regular"],
  heartFilled: [HeartIcon, "fill"],
  search: [MagnifyingGlassIcon, "regular"],
  offline: [WifiSlashIcon, "regular"],
  alert: [WarningCircleIcon, "regular"],
  camera: [CameraIcon, "regular"],
  flag: [FlagIcon, "regular"],                          // report
  prohibit: [ProhibitIcon, "regular"],                  // block
  coins: [CoinsIcon, "regular"],                        // payment
  share: [ShareNetworkIcon, "regular"],
  list: [ListBulletsIcon, "regular"],
  map: [MapTrifoldIcon, "regular"],
  settings: [GearSixIcon, "regular"],                   // Profile → Settings (UX 26 Dec)
  help: [QuestionIcon, "regular"],                      // Help & Feedback
  signOut: [SignOutIcon, "regular"],                    // Profile → Sign out (Paul 29 Dec)
  phoneAlerts: [DeviceMobileSpeakerIcon, "regular"],    // Profile → Notifications (phone alerts), unlike Activity's bell (Paul 26 Dec)
  filter: [SlidersHorizontalIcon, "regular"],           // filter sheet
  shield: [ShieldCheckIcon, "regular"],                 // privacy
  // selected tab states: the same icon, fill weight
  homeFill: [HouseIcon, "fill"],
  courtFill: [CourtBasketballIcon, "fill"],
  playersFill: [UsersThreeIcon, "fill"],
  calendarFill: [CalendarBlankIcon, "fill"],
  personFill: [UserCircleIcon, "fill"],
} as const satisfies Record<string, readonly [ComponentType<IconProps>, IconWeight]>;

export type IconName = keyof typeof MAP;

/** `strokeWidth` is accepted for older call sites and ignored: Phosphor's regular weight is the one line weight. */
export function Icon({ name, size = 24, color = palette.ink }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const [Glyph, weight] = MAP[name];
  // decorative: hidden from screen readers (the props reach the underlying Svg)
  const hidden = { accessible: false, importantForAccessibility: "no-hide-descendants" } as object;
  const mirror = isArabic && MIRRORED.has(name) ? { style: { transform: [{ scaleX: -1 }] } } : null;
  return <Glyph size={size} color={color} weight={weight} testID={`icon-${name}`} {...hidden} {...mirror} />;
}

/** Icons that point along the reading direction are mirrored in Arabic (right to left): forward, back, send. */
export const MIRRORED: ReadonlySet<IconName> = new Set<IconName>(["chevronRight", "back", "send", "signOut"]);   // signOut (29 Dec): mirrored like the other direction icons

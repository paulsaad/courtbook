/** Previews: the 12-activity catalogue (8 existing + the 4 of 0177, here switched ON to show them), with 0177's capabilities (29 Dec). */
import { buildCatalogue, type SportRow } from "../../lib/sports";
import { rememberCatalogue } from "../../lib/sportNames";
import { isArabic } from "../../lib/i18n";
export const ROWS12: SportRow[] = [
  { code: "padel", name_en: "Padel", name_ar: "بادل", active: true }, { code: "tennis", name_en: "Tennis", name_ar: "تنس", active: true },
  { code: "football", name_en: "Football", name_ar: "كرة القدم", active: true }, { code: "basketball", name_en: "Basketball", name_ar: "كرة السلة", active: true },
  { code: "volleyball", name_en: "Volleyball", name_ar: "الكرة الطائرة", active: true }, { code: "squash", name_en: "Squash", name_ar: "الاسكواش", active: true },
  { code: "badminton", name_en: "Badminton", name_ar: "الريشة الطائرة", active: true }, { code: "table_tennis", name_en: "Table tennis", name_ar: "تنس الطاولة", active: true },
  { code: "personal_training", name_en: "Personal training", name_ar: "التدريب الشخصي", active: true, facility: null, has_games: false, has_lessons: true, has_levels: false, icon: "personal_training" },
  { code: "skiing", name_en: "Skiing", name_ar: "التزلج", active: true, facility: null, has_games: false, has_lessons: true, has_levels: true, icon: "skiing" },
  { code: "swimming", name_en: "Swimming", name_ar: "السباحة", active: true, facility: "lane", has_games: false, has_lessons: true, has_levels: true, icon: "swimming" },
  { code: "yoga", name_en: "Yoga", name_ar: "اليوغا", active: true, facility: null, has_games: false, has_lessons: true, has_levels: false, icon: "yoga" },
];
export const CAT12 = rememberCatalogue(buildCatalogue(ROWS12, isArabic));

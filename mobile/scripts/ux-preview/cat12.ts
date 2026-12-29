/** A15 previews: the 12-activity catalogue (8 existing + 4 proposed), as the database would hold it; nothing is activated. */
import { buildCatalogue, type SportRow } from "../../lib/sports";
import { rememberCatalogue } from "../../lib/sportNames";
import { isArabic } from "../../lib/i18n";
export const ROWS12: SportRow[] = [
  { code: "padel", name_en: "Padel", name_ar: "بادل", active: true }, { code: "tennis", name_en: "Tennis", name_ar: "تنس", active: true },
  { code: "football", name_en: "Football", name_ar: "كرة القدم", active: true }, { code: "basketball", name_en: "Basketball", name_ar: "كرة السلة", active: true },
  { code: "volleyball", name_en: "Volleyball", name_ar: "الكرة الطائرة", active: true }, { code: "squash", name_en: "Squash", name_ar: "الاسكواش", active: true },
  { code: "badminton", name_en: "Badminton", name_ar: "الريشة الطائرة", active: true }, { code: "table_tennis", name_en: "Table tennis", name_ar: "تنس الطاولة", active: true },
  { code: "personal_training", name_en: "Personal training", name_ar: "التدريب الشخصي", active: true, has_courts: false },
  { code: "skiing", name_en: "Skiing", name_ar: "التزلج", active: true, has_courts: false },
  { code: "swimming", name_en: "Swimming", name_ar: "السباحة", active: true },
  { code: "yoga", name_en: "Yoga", name_ar: "اليوغا", active: true, has_courts: false },
];
export const CAT12 = rememberCatalogue(buildCatalogue(ROWS12, isArabic));

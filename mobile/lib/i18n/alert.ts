import { Alert, type AlertButton } from "react-native";
import { isArabic, tr } from "./index";

/**
 * The system dialogs (Alert.alert: 36 call sites) are translated in one place: title, message and button words.
 * Installed once at start, only when the interface is Arabic; English dialogs are untouched.
 */
let installed = false;
let untouched: typeof Alert.alert | null = null;
/** A dialog shown exactly as written (Profile → Language asks in the language being chosen, never translated). */
export const alertAsWritten: typeof Alert.alert = (...a) => (untouched ?? Alert.alert.bind(Alert))(...a);
export function installAlertTranslation(alert: { alert: typeof Alert.alert } = Alert): boolean {
  if (installed || !isArabic) return false;
  installed = true;
  const original = alert.alert.bind(alert);
  if (alert === Alert) untouched = original;
  // a message of several lines (the price-change question: what changed, the breakdown, "Nothing has been booked yet.")
  // is translated line by line; as one text it matched no entry and stayed English (27 Dec, Main M7 renders)
  const lines = (m: string) => (m.includes("\n") && tr(m) === m ? m.split("\n").map((l) => (l ? tr(l) : l)).join("\n") : tr(m));
  alert.alert = (title, message, buttons, options) =>
    original(tr(title ?? ""), message == null ? message : lines(message),
      buttons?.map((b: AlertButton) => (b.text ? { ...b, text: tr(b.text) } : b)), options);
  return true;
}

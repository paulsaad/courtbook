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
  alert.alert = (title, message, buttons, options) =>
    original(tr(title ?? ""), message == null ? message : tr(message),
      buttons?.map((b: AlertButton) => (b.text ? { ...b, text: tr(b.text) } : b)), options);
  return true;
}

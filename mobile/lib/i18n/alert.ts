import { Alert, type AlertButton } from "react-native";
import { isArabic, tr } from "./index";

/**
 * The system dialogs (Alert.alert: 36 call sites) are translated in one place: title, message and button words.
 * Installed once at start, only when the interface is Arabic; English dialogs are untouched.
 */
let installed = false;
export function installAlertTranslation(alert: { alert: typeof Alert.alert } = Alert): boolean {
  if (installed || !isArabic) return false;
  installed = true;
  const original = alert.alert.bind(alert);
  alert.alert = (title, message, buttons, options) =>
    original(tr(title ?? ""), message == null ? message : tr(message),
      buttons?.map((b: AlertButton) => (b.text ? { ...b, text: tr(b.text) } : b)), options);
  return true;
}

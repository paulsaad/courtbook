import type { Locale } from "../config";
import { en, type MessageKey } from "./en";
import { ar } from "./ar";

export type { MessageKey };
const ALL: Record<Locale, Record<MessageKey, string>> = { en, ar };

/** t(key, vars): the text in this language, {name} placeholders filled in; English if a key were ever missing. */
export function translator(locale: Locale) {
  const m = ALL[locale] ?? en;
  return (key: MessageKey, vars?: Record<string, string | number>) =>
    (m[key] ?? en[key]).replace(/\{(\w+)\}/g, (_, k: string) => (vars && k in vars ? String(vars[k]) : `{${k}}`));
}
export const messagesFor = (locale: Locale) => ALL[locale] ?? en;

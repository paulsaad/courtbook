"use client";
import { createContext, useContext, useMemo } from "react";
import type { Locale } from "./config";
import { translator } from "./messages";

const Ctx = createContext<Locale>("en");

/** Gives client components the page's language (set once by the root layout from the server's choice). */
export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}
export const useLocale = () => useContext(Ctx);
export function useT() {
  const locale = useContext(Ctx);
  return useMemo(() => translator(locale), [locale]);
}

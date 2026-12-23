import { cookies } from "next/headers";
import { LOCALE_COOKIE, pickLocale, type Locale } from "./config";

/** The page's language on the server (layout, pages): the cookie, if that language is offered here. */
export async function getLocale(): Promise<Locale> {
  return pickLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

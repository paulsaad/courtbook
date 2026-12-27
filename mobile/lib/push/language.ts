/**
 * P-14 / Paul A7 (27 Dec): the lock-screen text in the phone's interface language. The language belongs to this phone's
 * installation (Main's dev/125 e014e52d: push_devices.lang, set_push_language bound to the account that owns the
 * installation). Sent after each bind or heartbeat: the language is fixed for a run (switching it restarts the app), so a
 * change reaches the server at the next launch. A server without the function (PGRST202 / 42883) is skipped quietly;
 * any other failure is retried at the next heartbeat. The texts stay the fixed generic ones in either language.
 */
export type SetLang = (a: { p_installation: string; p_lang: "en" | "ar" }) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
const missing = (e: { code?: string } | null) => e?.code === "PGRST202" || e?.code === "42883";
let sentFor: string | null = null;   // `${owner}|${installation}|${lang}` once the server confirmed it this run
export function __resetPushLanguage() { sentFor = null; }

export async function sendPushLanguage(set: SetLang, owner: string, installation: string, lang: "en" | "ar", stillOwner: () => boolean): Promise<"sent" | "skipped" | "unsupported" | "failed"> {
  const key = `${owner}|${installation}|${lang}`;
  if (sentFor === key) return "skipped";
  if (!stillOwner()) return "skipped";   // the account changed while binding: never set the language for another owner
  try {
    const { data, error } = await set({ p_installation: installation, p_lang: lang });
    if (error) return missing(error) ? "unsupported" : "failed";
    if (data !== true) return "failed";
    if (stillOwner()) sentFor = key;
    return "sent";
  } catch { return "failed"; }
}

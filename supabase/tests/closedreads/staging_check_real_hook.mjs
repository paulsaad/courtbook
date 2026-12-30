// Only for staging_check_real.sh: the staging check's own project address is answered by the Supabase stack on this
// machine. Nothing is emulated: sign-in, API, Realtime and the database are the real programs; only the address changes.
import { register } from "node:module";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.API_URL ?? "")) throw new Error("local stack only");
const wrap = `import { createClient as real } from "@supabase/supabase-js"; export const createClient = (_url, key, o) => real(${JSON.stringify(process.env.API_URL)}, key, o);`;
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) {
  if (s === "@supabase/supabase-js" && c.parentURL?.endsWith("/staging_closed_reads.mjs")) return { url: new URL("./closedreads/real-client.mjs", c.parentURL).href, format: "module", shortCircuit: true };
  return n(s, c); }
export async function load(u, c, n) { return u.endsWith("/closedreads/real-client.mjs") ? { format: "module", source: ${JSON.stringify(wrap)}, shortCircuit: true } : n(u, c); }`));
const real = globalThis.fetch, host = `https://${process.env.EXPECTED_REF}.supabase.co`;
globalThis.fetch = (u, o) => real(String(u).startsWith(host) ? process.env.API_URL + String(u).slice(host.length) : u, o);

// Only for staging_check_full.sh: the staging check gets a stand-in for the parts of Supabase that a local machine lacks.
import { register } from "node:module";
const to = new URL("./staging_check_standin.mjs", import.meta.url).href;
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) {
  return s === "@supabase/supabase-js" && c.parentURL?.endsWith("/staging_closed_reads.mjs") ? { url: ${JSON.stringify(to)}, shortCircuit: true } : n(s, c); }`));
// the script calls the project's own address; here that is the local PostgREST. GraphQL: as staging without pg_graphql.
const real = globalThis.fetch;
globalThis.fetch = (u, o) => {
  const url = String(u), host = `https://${process.env.EXPECTED_REF}.supabase.co`;
  if (url.startsWith(`${host}/graphql/`)) return Promise.resolve(new Response(JSON.stringify({ errors: [{ message: "pg_graphql is not installed" }] }), { status: 200 }));
  return real(url.startsWith(host) ? process.env.API_URL + url.slice(host.length) : u, o);
};
